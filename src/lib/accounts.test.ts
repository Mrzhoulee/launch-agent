import { beforeAll, describe, expect, it } from "vitest";
import { authenticate, AccountError, readSession, signUp, startSession, endSession, defaultWorkspaceFor } from "./accounts";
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
