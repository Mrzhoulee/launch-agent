import { beforeAll, describe, expect, it } from "vitest";
import { authenticate, AccountError, readSession, signUp, startSession, endSession, defaultWorkspaceFor, signInWithGoogle, nameFromEmail, createInvite, listMembers } from "./accounts";
import { hashPassword, verifyPassword } from "./auth/password";
import { getDb, type Db } from "./db";

let db: Db;

describe("passwords", () => {
  it("verifies the right password only", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong password", hash)).toBe(false);
    expect(await verifyPassword("anything", "not a hash")).toBe(false);
  });
});

describe("accounts", () => {
  beforeAll(async () => {
    db = await getDb();
  });

  it("signs up a user with their own workspace", async () => {
    const { user, workspace } = await signUp(db, {
      name: "Otto",
      email: "Otto@Example.com ",
      company: "Northwind",
      password: "a long enough password",
      timezone: "Asia/Bangkok",
    });
    expect(user.email).toBe("otto@example.com");
    expect(workspace.name).toBe("Northwind");
    expect(workspace.timezone).toBe("Asia/Bangkok");
    expect(workspace.senderName).toBe("Otto");
    expect((await defaultWorkspaceFor(db, user.id))?.id).toBe(workspace.id);
  });

  it("rejects duplicate emails and short passwords", async () => {
    await expect(
      signUp(db, { name: "A", email: "otto@example.com", company: "B", password: "a long enough password", timezone: "UTC" }),
    ).rejects.toThrow(AccountError);
    await expect(
      signUp(db, { name: "A", email: "new@example.com", company: "B", password: "short", timezone: "UTC" }),
    ).rejects.toThrow(/at least/);
  });

  it("signs in with the right password and gives one message for every failure", async () => {
    const user = await authenticate(db, "OTTO@example.com", "a long enough password");
    expect(user.email).toBe("otto@example.com");
    await expect(authenticate(db, "otto@example.com", "nope")).rejects.toThrow("That email and password do not match.");
    await expect(authenticate(db, "nobody@example.com", "nope")).rejects.toThrow("That email and password do not match.");
  });

  it("locks an email after repeated failures", async () => {
    const now = new Date();
    for (let i = 0; i < 10; i++) {
      await expect(authenticate(db, "locked@example.com", "nope", now)).rejects.toThrow(AccountError);
    }
    await expect(authenticate(db, "locked@example.com", "nope", now)).rejects.toThrow(/Too many attempts/);
    const later = new Date(now.getTime() + 16 * 60_000);
    await expect(authenticate(db, "locked@example.com", "nope", later)).rejects.toThrow("That email and password do not match.");
  });

  it("creates, reads and ends sessions", async () => {
    const user = await authenticate(db, "otto@example.com", "a long enough password");
    const workspace = (await defaultWorkspaceFor(db, user.id))!;
    const { token } = await startSession(db, user.id, workspace.id);
    const session = await readSession(db, token);
    expect(session?.user.id).toBe(user.id);
    expect(session?.workspace.id).toBe(workspace.id);

    expect(await readSession(db, "not-a-real-token")).toBeUndefined();
    const future = new Date(Date.now() + 31 * 86_400_000);
    expect(await readSession(db, token, future)).toBeUndefined();

    await endSession(db, token);
    expect(await readSession(db, token)).toBeUndefined();
  });
});

describe("sign in with Google", () => {
  beforeAll(async () => {
    db = await getDb();
  });

  it("creates an account and workspace named after the email the first time", async () => {
    const { user, workspace, created } = await signInWithGoogle(db, { email: "Bola.Ade@Example.com", timezone: "Africa/Lagos" });
    expect(created).toBe(true);
    expect(user.email).toBe("bola.ade@example.com");
    expect(user.name).toBe("Bola Ade");
    expect(workspace.name).toBe("Bola Ade");
    expect(workspace.timezone).toBe("Africa/Lagos");
    expect(workspace.senderName).toBe("Bola");
    const handle = await signInWithGoogle(db, { email: "zhoulee1956@example.com", timezone: "UTC" });
    expect(handle.workspace.senderName).toBe("");
  });

  it("signs in the same account next time without creating another", async () => {
    const first = await signInWithGoogle(db, { email: "bola.ade@example.com", timezone: "UTC" });
    expect(first.created).toBe(false);
    expect(first.user.name).toBe("Bola Ade");
    expect(first.workspace.timezone).toBe("Africa/Lagos");
  });

  it("signs in an account that was made with a password", async () => {
    await signUp(db, { name: "Pat", email: "pat@example.com", company: "Acme", password: "a long enough password", timezone: "UTC" });
    const { user, workspace, created } = await signInWithGoogle(db, { email: "PAT@example.com", timezone: "UTC" });
    expect(created).toBe(false);
    expect(user.name).toBe("Pat");
    expect(workspace.name).toBe("Acme");
  });

  it("joins the team on an invite link", async () => {
    const owner = await signUp(db, { name: "Owner", email: "owner@team.com", company: "Team Co", password: "a long enough password", timezone: "UTC" });
    const token = await createInvite(db, owner.workspace.id, owner.user);
    const { workspace, created } = await signInWithGoogle(db, { email: "new.mate@gmail.com", timezone: "bad/zone", inviteToken: token });
    expect(created).toBe(true);
    expect(workspace.id).toBe(owner.workspace.id);
    expect((await listMembers(db, owner.workspace.id)).map((m) => m.email)).toContain("new.mate@gmail.com");
  });

  it("refuses an email that is not valid", async () => {
    await expect(signInWithGoogle(db, { email: "not an email", timezone: "UTC" })).rejects.toThrow(AccountError);
  });

  it("names people from their email", () => {
    expect(nameFromEmail("otto.tan@x.com")).toBe("Otto Tan");
    expect(nameFromEmail("zhoulee1956@gmail.com")).toBe("Zhoulee1956");
    expect(nameFromEmail("a_b-c+d@x.com")).toBe("A B C D");
  });
});
