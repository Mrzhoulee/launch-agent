/**
 * Small timezone helpers built on Intl, so we do not need a date library.
 * Dates are YYYY-MM-DD strings and times are HH:mm strings in a workspace timezone.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function isTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall clock parts of an instant in a timezone. */
function partsIn(instant: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const out: Record<string, number> = {};
  for (const p of fmt.formatToParts(instant)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Offset of a timezone from UTC at an instant, in milliseconds. */
function offsetMs(instant: Date, tz: string): number {
  const p = partsIn(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Converts a local date and time in a timezone to the matching instant. */
export function zonedToInstant(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  // Two passes settle the offset across daylight saving changes.
  let guess = wall - offsetMs(new Date(wall), tz);
  guess = wall - offsetMs(new Date(guess), tz);
  return new Date(guess);
}

/** Local date (YYYY-MM-DD) of an instant in a timezone. */
export function localDate(instant: Date, tz: string): string {
  const p = partsIn(instant, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Local wall clock time of an instant in a timezone, as HH:mm. */
export function localTime(instant: Date, tz: string): string {
  const p = partsIn(instant, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Local hour (0 to 23) of an instant in a timezone. */
export function localHour(instant: Date, tz: string): number {
  return partsIn(instant, tz).hour;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Whole days from a to b (b minus a). */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number) as [number, number, number];
  const [by, bm, bd] = b.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** "9:05 AM" in a timezone. */
export function formatClock(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(instant);
}

/** "Today 9:00 AM", "Tomorrow 9:00 AM", "Yesterday 9:00 AM" or "Fri, Nov 14, 9:00 AM". */
export function formatWhen(instant: Date, tz: string, now: Date = new Date()): string {
  const day = localDate(instant, tz);
  const today = localDate(now, tz);
  const time = formatTime(instant, tz);
  const diff = daysBetween(today, day);
  if (diff === 0) return `Today ${time}`;
  if (diff === 1) return `Tomorrow ${time}`;
  if (diff === -1) return `Yesterday ${time}`;
  return formatDayTime(instant, tz);
}

/** "Fri, Nov 14, 9:00 AM", for places people may read days later. */
export function formatDayTime(instant: Date, tz: string): string {
  return `${formatDay(localDate(instant, tz))}, ${formatTime(instant, tz)}`;
}

function formatTime(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(instant);
}

/** "30 minutes", "2 hours" or "1 h 30 min". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} ${h === 1 ? "hour" : "hours"}`;
}

/** "Fri, Nov 14" for a local date string. */
export function formatDay(date: string, opts: { weekday?: boolean } = { weekday: true }): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: opts.weekday ? "short" : undefined,
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** "in 6 days", "tomorrow", "today", "3 days ago". */
export function relativeDays(from: string, to: string): string {
  const diff = daysBetween(from, to);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}

/** True when a local hour falls inside quiet hours. Handles windows that cross midnight. */
export function isQuietHour(hour: number, start: number | null, end: number | null): boolean {
  if (start == null || end == null || start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/**
 * Moves an instant out of quiet hours: anything that would land inside them
 * goes out when they end. Returns the instant unchanged otherwise.
 */
export function outsideQuietHours(instant: Date, tz: string, start: number | null, end: number | null): Date {
  if (start == null || end == null || !isQuietHour(localHour(instant, tz), start, end)) return instant;
  const today = localDate(instant, tz);
  const endTime = `${String(end).padStart(2, "0")}:00`;
  const sameDay = zonedToInstant(today, endTime, tz);
  return sameDay > instant ? sameDay : zonedToInstant(addDays(today, 1), endTime, tz);
}

/** "9 PM" for an hour of the day. */
export function formatHour(hour: number): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, hour)));
}

/** "3 minutes ago", "2 hours ago", "just now". */
export function timeAgo(instant: Date, now: Date = new Date()): string {
  const minutes = Math.round((now.getTime() - instant.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}
