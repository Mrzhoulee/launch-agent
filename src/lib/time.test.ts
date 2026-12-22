import { describe, expect, it } from "vitest";
import { addDays, daysBetween, formatWhen, isDate, localDate, localHour, localTime, zonedToInstant } from "./time";

describe("time helpers", () => {
  it("converts local wall time to the right instant", () => {
    expect(zonedToInstant("2026-11-02", "09:00", "Asia/Bangkok").toISOString()).toBe("2026-11-02T02:00:00.000Z");
    expect(zonedToInstant("2026-07-01", "09:00", "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(zonedToInstant("2026-12-01", "09:00", "America/New_York").toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });

  it("handles the day daylight saving ends", () => {
    // US DST ends 2026-11-01 at 2:00 AM local.
    expect(zonedToInstant("2026-11-01", "12:00", "America/New_York").toISOString()).toBe("2026-11-01T17:00:00.000Z");
  });

  it("reads local dates and hours", () => {
    const instant = new Date("2026-11-01T19:30:00Z");
    expect(localDate(instant, "Asia/Bangkok")).toBe("2026-11-02");
    expect(localHour(instant, "Asia/Bangkok")).toBe(2);
    expect(localDate(instant, "UTC")).toBe("2026-11-01");
  });

  it("does date math on plain dates", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-11-02", "2026-11-12")).toBe(10);
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-02-28")).toBe(true);
  });

  it("formats relative times for the queue", () => {
    const now = new Date("2026-11-02T01:00:00Z");
    expect(formatWhen(new Date("2026-11-02T02:00:00Z"), "Asia/Bangkok", now)).toBe("Today 9:00 AM");
    expect(formatWhen(new Date("2026-11-03T02:00:00Z"), "Asia/Bangkok", now)).toBe("Tomorrow 9:00 AM");
  });
});

describe("localTime", () => {
  it("gives the wall clock time in a timezone as HH:mm", () => {
    expect(localTime(new Date("2026-12-22T10:09:00Z"), "Asia/Bangkok")).toBe("17:09");
    expect(localTime(new Date("2026-12-22T23:05:00Z"), "UTC")).toBe("23:05");
  });
});
