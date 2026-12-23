import type { Day } from "./types.ts";

/** A "day" runs 4 a.m. to 4 a.m., so 1 a.m. still belongs to the evening before. */
export const DAY_STARTS_AT = 4;
export const WEEKLY_TARGET = 4;

function localParts(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/** Calendar arithmetic in UTC, so daylight saving changes can't skip or repeat a day. */
export function addDays(day: string, count: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}

export function dayKey(now: Date, timeZone: string): string {
  const { date, hour } = localParts(now, timeZone);
  return hour < DAY_STARTS_AT ? addDays(date, -1) : date;
}

export function isEvening(now: Date, timeZone: string): boolean {
  const { hour } = localParts(now, timeZone);
  return hour >= 20 || hour < DAY_STARTS_AT;
}

export type DayStatus = "no_plan" | "no_record" | "done" | "partial" | "not_started";

/** The latest check-in is the truth. A missing check-in is "no record", never a failure. */
export function dayStatus(day: Day | undefined): DayStatus {
  if (!day) return "no_plan";
  return day.checkIns.at(-1)?.result ?? "no_record";
}

export function countsTowardWeek(day: Day | undefined): boolean {
  const last = day?.checkIns.at(-1);
  return last?.result === "done" && last.beforeScroll === true;
}

/** The seven days ending today, oldest first. */
export function lastSevenDays(days: Day[], today: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const key = addDays(today, i - 6);
    const day = days.find((d) => d.plan.day === key);
    return { key, day, status: dayStatus(day), counts: countsTowardWeek(day) };
  });
}
