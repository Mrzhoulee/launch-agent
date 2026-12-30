import type { Category } from "@/lib/integrations/catalog";

/** What Ignita does, and the kinds of tool it does it in. Reads as a sentence with the tools' names after it. */
export const JOBS: ReadonlyArray<{ job: string; of: readonly Category[] }> = [
  { job: "Posts on", of: ["Social"] },
  { job: "Plans videos for", of: ["Video"] },
  { job: "Makes designs and clips with", of: ["Creative"] },
  { job: "Sends emails from", of: ["Email"] },
  { job: "Writes launch posts for", of: ["Launch sites"] },
  { job: "Writes articles and newsletters in", of: ["Blog", "Newsletter"] },
  { job: "Talks to your community in", of: ["Community", "Customer chat"] },
  { job: "Works with your team in", of: ["Team chat", "Calendar"] },
  { job: "Turns the plan into tasks in", of: ["Planning"] },
  { job: "Adds the people it finds to", of: ["Sales"] },
  { job: "Counts results from", of: ["Results"] },
  { job: "Reaches any other app through", of: ["Automation"] },
];

/** The tools under each job, without the jobs that have none right now. */
export function byJob<T extends { category: Category }>(tools: readonly T[]): Array<{ job: string; tools: T[] }> {
  return JOBS.map(({ job, of }) => ({ job, tools: tools.filter((t) => of.includes(t.category)) })).filter((g) => g.tools.length > 0);
}
