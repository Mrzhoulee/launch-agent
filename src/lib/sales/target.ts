import { LOOKING_FOR, WRONG_REASONS, type LookingFor, type SalesTarget, type WrongReason } from "../types";

/**
 * What the founder taught Ignita about real users of one product: who they are
 * in the founder's own words, and the people Ignita got wrong. Every search for
 * that product starts from it.
 */

const WHO_MAX = 500;
/** Links of wrong people are kept so they never come back. Only the newest few are shown to Claude. */
const WRONG_MAX = 100;
const WRONG_SHOWN = 12;

export const WRONG_LABEL: Record<WrongReason, string> = {
  business: "A business, not a person",
  not_a_person: "An article or a page, not a person",
  no_need: "They don't need it",
  seller: "They sell something like it",
  other: "Something else",
};

export function targetOf(saved: SalesTarget | null | undefined): SalesTarget {
  return { looking: saved?.looking ?? "auto", who: saved?.who ?? "", wrong: saved?.wrong ?? [] };
}

export function isLooking(value: string): value is LookingFor {
  return (LOOKING_FOR as readonly string[]).includes(value);
}

export function isWrongReason(value: string): value is WrongReason {
  return (WRONG_REASONS as readonly string[]).includes(value);
}

export function withWho(saved: SalesTarget | null | undefined, input: { looking: LookingFor; who: string }): SalesTarget {
  return { ...targetOf(saved), looking: input.looking, who: input.who.replace(/\s+/g, " ").trim().slice(0, WHO_MAX) };
}

export function withWrong(saved: SalesTarget | null | undefined, wrong: { link: string; about: string; reason: WrongReason }): SalesTarget {
  const t = targetOf(saved);
  const about = wrong.about.replace(/\s+/g, " ").trim().slice(0, 300);
  return { ...t, wrong: [{ ...wrong, about }, ...t.wrong.filter((w) => !wrong.link || w.link !== wrong.link)].slice(0, WRONG_MAX) };
}

/** Links of people the founder said are wrong, so no search brings them back. */
export function wrongLinks(saved: SalesTarget | null | undefined): string[] {
  return targetOf(saved).wrong.map((w) => w.link).filter(Boolean);
}

/** Lines for Claude's prompts. Empty when the founder has not said anything yet. */
export function targetLines(target: SalesTarget): string[] {
  return [
    ...(target.who ? [`A real user, in the founder's own words: ${target.who}`] : []),
    ...(target.wrong.length
      ? ["People the founder said are not real users. Never pick anyone like them:", ...target.wrong.slice(0, WRONG_SHOWN).map((w) => `- ${w.about || w.link} (${WRONG_LABEL[w.reason]})`)]
      : []),
  ];
}
