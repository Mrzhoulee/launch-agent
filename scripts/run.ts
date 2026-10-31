/**
 * Run the agent from the command line.
 *   npm run overnight   runs the night shift now
 *   npm run dispatch    sends approved work that is due
 */
import { dispatchDue } from "../src/lib/agent/dispatch";
import { runNightShift } from "../src/lib/agent/night-shift";
import { getDb } from "../src/lib/db";
import { getWorkspace } from "../src/lib/store";

async function main() {
  const command = process.argv[2];
  const db = await getDb();
  const workspace = await getWorkspace(db);

  if (command === "overnight") {
    const run = await runNightShift(db, workspace, { trigger: "manual" });
    console.log(run.summary);
    return;
  }
  if (command === "dispatch") {
    const { sent, failed } = await dispatchDue(db, workspace);
    console.log(`Sent ${sent}. Failed ${failed}.`);
    return;
  }
  console.error("Usage: tsx scripts/run.ts overnight|dispatch");
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
