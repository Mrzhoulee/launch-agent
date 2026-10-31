/**
 * Run the agent from the command line, for every workspace.
 *   npm run agent       draft what is coming up and send what is due, like the hourly scheduler
 *   npm run dispatch    only send approved work that is due
 */
import { dispatchDue } from "../src/lib/agent/dispatch";
import { tickAll } from "../src/lib/agent/runner";
import { getDb } from "../src/lib/db";
import { listWorkspaces } from "../src/lib/store";

async function main() {
  const command = process.argv[2];
  const db = await getDb();

  if (command === "agent") {
    for (const r of await tickAll(db)) console.log(`${r.workspaceId}: ${r.error ?? r.summary}`);
    return;
  }
  if (command === "dispatch") {
    for (const workspace of await listWorkspaces(db)) {
      const { sent, failed, held } = await dispatchDue(db, workspace);
      console.log(`${workspace.name}: sent ${sent}, failed ${failed}, held ${held}.`);
    }
    return;
  }
  console.error("Usage: tsx scripts/run.ts agent|dispatch");
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
