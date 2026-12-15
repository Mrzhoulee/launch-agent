/**
 * Your pitch: the founder writes their first message once, in their own
 * words, with two spots. Claude fills only [about them] with one true line
 * about the person, and [first name] comes from what the founder typed.
 * Every other word goes out exactly as the founder wrote it.
 */

export const ABOUT_SLOT = "[about them]";
export const NAME_SLOT = "[first name]";
export const PITCH_MAX = 1500;

/** Accepts [About them], [Name], [ first name ] and the like. */
export function normalizePitch(pitch: string): string {
  return pitch
    .replace(/\[\s*about\s+them\s*\]/gi, ABOUT_SLOT)
    .replace(/\[\s*(first\s+name|name)\s*\]/gi, NAME_SLOT)
    .trim();
}

/** Why a pitch cannot be saved, or null. An empty pitch is fine: it switches the pitch off. */
export function pitchProblem(pitch: string): string | null {
  const p = normalizePitch(pitch);
  if (!p) return null;
  if (p.length > PITCH_MAX) return "Keep your pitch under 1,500 characters.";
  const spots = p.split(ABOUT_SLOT).length - 1;
  if (spots === 0) return `Put ${ABOUT_SLOT} where the line about each person should go.`;
  if (spots > 1) return `Use ${ABOUT_SLOT} once.`;
  return null;
}

export function fillPitch(pitch: string, fill: { firstName: string; aboutThem: string }): string {
  const p = normalizePitch(pitch);
  const name = fill.firstName.trim() || "there";
  let about = fill.aboutThem.trim();
  // Let the founder's own punctuation close the sentence.
  const after = p.slice(p.indexOf(ABOUT_SLOT) + ABOUT_SLOT.length);
  if (/^[.!?,;:]/.test(after)) about = about.replace(/[.!?,;:]+$/, "");
  return p.split(NAME_SLOT).join(name).replace(ABOUT_SLOT, about);
}
