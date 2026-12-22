import type { SalesChannel } from "../types";

/**
 * Reply chance: the checks that cold messages with high reply rates have in
 * common. Plain rules in code, so a founder sees exactly why a message is weak
 * and what fixes it. Runs in the browser too, so the score moves as they edit.
 */

export const CHANNEL_INFO: Record<SalesChannel, { name: string; minWords: number; maxWords: number }> = {
  email: { name: "Email", minWords: 25, maxWords: 120 },
  x: { name: "X DM", minWords: 12, maxWords: 60 },
  linkedin: { name: "LinkedIn", minWords: 15, maxWords: 80 },
  other: { name: "Other DM", minWords: 12, maxWords: 100 },
};

export type Check = { id: string; ok: boolean; label: string; fix: string };
export type ReplyChance = { score: number; level: "high" | "medium" | "low"; checks: Check[] };

const HYPE = [
  "revolutionary",
  "revolutionize",
  "game changer",
  "game changing",
  "cutting edge",
  "best in class",
  "world class",
  "state of the art",
  "seamless",
  "seamlessly",
  "synergy",
  "leverage",
  "innovative",
  "disrupt",
  "disruptive",
  "supercharge",
  "skyrocket",
  "unlock",
  "10x",
  "next level",
  "no brainer",
  "guaranteed",
  "hope this email finds you well",
  "hope this finds you well",
  "hope you are well",
  "hope you're well",
  "touch base",
  "circle back",
  "just following up",
  "just checking in",
  "bumping this",
  "quick question",
];

const MEETING =
  /\b(\d+\s*min(?:ute)?s?\b|hop on a\b|jump on a\b|(?:schedule|book|set up|arrange|grab)\s+(?:a\s+)?(?:quick\s+)?(?:call|demo|meeting|chat)\b|calendly|cal\.com|my calendar|demo\b|zoom call)/i;

const STOPWORDS = new Set(
  "about after again also back been before being from have here into just last like more most much next only over said same some than that their them then there these they this those very week what when which while will with your yours today month year".split(" "),
);

const YOU = new Set(["you", "your", "you're", "youre", "yours", "you've", "you'll", "you'd", "yourself"]);
const ME = new Set(["i", "i'm", "im", "i've", "i'll", "i'd", "me", "my", "mine", "we", "we're", "we've", "we'll", "our", "ours", "us"]);

/**
 * Thai and Lao put no spaces between words. Counting about four characters to a word, vowel and tone marks
 * included, comes within a word or two of a dictionary split, and it gives the same number on the server and
 * in every browser, which a page needs to load cleanly.
 */
const THAI_LAO = /[\u0E00-\u0EFF]/g;
const CHARS_PER_THAI_WORD = 4;
/** Chinese and Japanese: about two characters to a word. */
const CJK = /[\u3040-\u30FF\u3400-\u9FFF]/g;

/** Thai you and I, counted inside unspaced text. Longer forms first, so ดิฉัน is not also counted as ฉัน. */
const THAI_YOU = /คุณ|ท่าน/g;
const THAI_ME = /กระผม|ผม|ดิฉัน|ฉัน|เรา/g;

/** Thai questions often end with a question word and a polite ending instead of a question mark. */
const THAI_QUESTION = /(ไหม|มั้ย|ไม๊|หรือเปล่า|รึเปล่า|หรือไม่|เหรอ|หรอ|อะไร|ยังไง|อย่างไร|เมื่อไหร่|ที่ไหน|กี่)(ครับ|คับ|คะ|ค่ะ|จ้ะ|จ๊ะ|นะครับ|นะคะ)?$/;

function endsWithQuestion(text: string): boolean {
  const t = text.trim();
  return /\?[\s)"'\p{Extended_Pictographic}]*$/u.test(t) || THAI_QUESTION.test(t.replace(/[\s)"'\p{Extended_Pictographic}]+$/u, ""));
}

function plain(text: string): string {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
}

export function wordCount(text: string): number {
  const thai = (text.match(THAI_LAO) ?? []).length;
  const cjk = (text.match(CJK) ?? []).length;
  const spaced = text
    .replace(THAI_LAO, " ")
    .replace(CJK, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return spaced + Math.round(thai / CHARS_PER_THAI_WORD) + Math.round(cjk / 2);
}

function tokens(text: string): string[] {
  return plain(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .map((t) => t.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

/** Runs of Thai text in a hook, cut into overlapping six character pieces to look for in the message. */
function thaiPieces(text: string): string[] {
  const pieces: string[] = [];
  for (const run of text.match(/[\u0E00-\u0E7F]{6,}/g) ?? []) {
    for (let i = 0; i + 6 <= run.length; i += 2) pieces.push(run.slice(i, i + 6));
  }
  return pieces;
}

/** The text without [placeholders] like [Your name], which say nothing about the reader. */
function withoutPlaceholders(text: string): string {
  return text.replace(/\[[^\]]*\]/g, " ");
}

/** The last line that is not a sign off like "Cheers," or "[Your name]". */
function lastContentLine(text: string): string {
  const lines = plain(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  while (lines.length > 1) {
    const last = lines[lines.length - 1]!;
    if (!last.includes("?") && !endsWithQuestion(last) && wordCount(last) <= 4) lines.pop();
    else break;
  }
  return lines[lines.length - 1] ?? "";
}

/** The first sentence after any greeting line like "Hi Dana,". */
function firstSentence(text: string): string {
  let body = plain(text).trim();
  body = body.replace(/^(hi|hey|hello|dear|morning|good morning)\b[^\n]{0,40}\n+/i, "");
  body = body.replace(/^(hi|hey|hello|dear)\s+[^\s,!.?]+(?:\s+[^\s,!.?]+)?\s*[,!.]\s*/i, "");
  return body.split(/(?<=[.!?])\s+|\n/)[0]?.trim() ?? "";
}

function hypeFound(text: string): string[] {
  const norm = ` ${plain(text).toLowerCase().replace(/-/g, " ").replace(/\s+/g, " ")} `;
  return HYPE.filter((phrase) => new RegExp(`(^|[^\\p{L}\\p{N}])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(norm));
}

function subjectProblem(subject: string): boolean {
  const s = subject.trim();
  const words = wordCount(s);
  const shouting = (s.match(/\b[A-Z]{4,}\b/g) ?? []).length >= 2 || (s.length >= 6 && /[A-Z]/.test(s) && s === s.toUpperCase());
  const salesy = /\b(free|offer|deal|discount|limited time|act now|opportunity|guarantee|guaranteed|exclusive)\b/i.test(s) || /\d+\s*%\s*off/i.test(s);
  return words < 1 || words > 6 || s.includes("!") || shouting || salesy;
}

export function replyChance(input: { channel: SalesChannel; subject: string; message: string; hook: string; ownDomain?: string }): ReplyChance {
  const { channel, message } = input;
  const info = CHANNEL_INFO[channel];
  const words = wordCount(withoutPlaceholders(message));
  const checks: Check[] = [];
  const add = (id: string, ok: boolean, label: string, fix: string) => checks.push({ id, ok, label, fix });

  add(
    "length",
    words >= info.minWords && words <= info.maxWords,
    "Short enough to read in 20 seconds",
    words > info.maxWords
      ? `Cut it to ${info.maxWords} words or fewer for ${info.name}. It has ${words}.`
      : `Add a line about why you are writing to them. It has ${words} words.`,
  );

  const hookWords = new Set(tokens(input.hook).filter((t) => t.length >= 4 && !STOPWORDS.has(t)));
  const said = new Set(tokens(message));
  const specific = (hookWords.size > 0 && [...hookWords].some((t) => said.has(t))) || thaiPieces(input.hook).some((p) => message.includes(p));
  add(
    "specific",
    specific,
    "Mentions something specific about them",
    input.hook.trim()
      ? `Open with the detail about them: ${input.hook.trim()}`
      : "Add one true detail about them, like a recent post, launch or hire. Paste it under What you know, then write it again.",
  );

  const counted = tokens(withoutPlaceholders(message));
  const you = counted.filter((t) => YOU.has(t)).length + (message.match(THAI_YOU) ?? []).length;
  const me = counted.filter((t) => ME.has(t)).length + (message.match(THAI_ME) ?? []).length;
  add("aboutThem", you >= me, "More about them than about you", "Swap a sentence about you for one about their situation.");

  const opener = firstSentence(message);
  add(
    "opener",
    !/^(i|i'm|im|i am|i've|my name|hope|i hope|just|quick question|we|we're|our|let me introduce|allow me|my company|i wanted|i'd like|i would like)\b/i.test(opener),
    "Opens with them, not with you",
    "Start with the detail about them instead of a greeting or your name.",
  );

  const lastSentence = lastContentLine(message).split(/(?<=[.!?])\s+/).pop() ?? "";
  add(
    "question",
    endsWithQuestion(lastSentence),
    "Ends with an easy question",
    "End with a question they can answer in a few words, like: Worth a look?",
  );

  add("smallAsk", !MEETING.test(message), "Asks for interest, not a meeting", "Ask if they are interested first. Suggest a call after they reply.");

  add("oneAsk", (message.match(/\?/g) ?? []).length <= 2, "One clear ask", "Keep one question. Cut the others.");

  const domain = input.ownDomain?.trim().toLowerCase();
  const hasLink = /(https?:\/\/|www\.|\[link\])/i.test(message) || Boolean(domain && message.toLowerCase().includes(domain));
  add("noLink", !hasLink, "No links in the first message", "Remove the link and send it when they reply. Links in a first email also hurt delivery.");

  const hype = hypeFound(message);
  add("noHype", hype.length === 0, "No hype or filler", `Cut: ${hype.join(", ")}.`);

  if (channel === "email") {
    add(
      "subject",
      !subjectProblem(input.subject),
      "Short, plain subject",
      "Use two to five plain words with no caps or exclamation marks and nothing that sounds like an offer.",
    );
  }

  const passed = checks.filter((c) => c.ok).length;
  const score = Math.round((passed / checks.length) * 100);
  return { score, level: score >= 85 ? "high" : score >= 60 ? "medium" : "low", checks };
}
