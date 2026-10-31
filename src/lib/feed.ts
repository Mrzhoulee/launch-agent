import type { Launch, Task } from "./db/schema";
import { CATALOG } from "./integrations/catalog";
import { addDays, zonedToInstant } from "./time";

/** Builds an iCalendar feed of a launch plan that any calendar app can subscribe to. */

function esc(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function stamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/** Lines over 75 octets are folded, as the spec requires. */
function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, "utf8") > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = ch;
    } else current += ch;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function launchFeed(launch: Launch, plan: Task[], timezone: string, host: string): string {
  const now = stamp(new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Launch Agent//Launch plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`${launch.name} launch`)}`,
    "BEGIN:VEVENT",
    `UID:${launch.id}-launch-day@${host}`,
    `DTSTAMP:${now}`,
    `DTSTART;VALUE=DATE:${launch.launchDate.replace(/-/g, "")}`,
    `DTEND;VALUE=DATE:${addDays(launch.launchDate, 1).replace(/-/g, "")}`,
    `SUMMARY:${esc(`Launch day: ${launch.name}`)}`,
    `DESCRIPTION:${esc(`Goal: ${launch.goal}`)}`,
    "END:VEVENT",
  ];
  for (const t of plan) {
    if (t.status === "skipped") continue;
    const start = zonedToInstant(t.dueDate, t.dueTime, timezone);
    const end = new Date(start.getTime() + 15 * 60_000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${t.id}@${host}`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(`${CATALOG[t.channel].name}: ${t.title}`)}`,
      `DESCRIPTION:${esc(`${t.brief}\n\nStatus: ${t.status === "planned" ? "planned, Claude drafts it ahead of time" : "drafted"}`)}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
