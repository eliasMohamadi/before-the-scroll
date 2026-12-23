import { describe, expect, it } from "vitest";
import { addDays, dayKey, isEvening, lastSevenDays } from "../src/shared/day.ts";
import type { CheckIn, Day } from "../src/shared/types.ts";

const tz = "America/New_York";
const day = (key: string, ...results: Partial<CheckIn>[]) =>
  ({ plan: { day: key }, sessions: [], checkIns: results }) as unknown as Day;

describe("day boundaries", () => {
  it("keeps 1 a.m. in the evening before and rolls over at 4 a.m.", () => {
    expect(dayKey(new Date("2026-01-16T06:00:00Z"), tz)).toBe("2026-01-15"); // 1:00 a.m.
    expect(dayKey(new Date("2026-01-16T08:59:59Z"), tz)).toBe("2026-01-15"); // 3:59 a.m.
    expect(dayKey(new Date("2026-01-16T09:00:00Z"), tz)).toBe("2026-01-16"); // 4:00 a.m.
  });
  it("survives both daylight saving changes and the new year", () => {
    expect(dayKey(new Date("2026-03-08T08:00:00Z"), tz)).toBe("2026-03-08"); // 4 a.m. EDT, spring forward
    expect(dayKey(new Date("2026-11-01T08:59:00Z"), tz)).toBe("2026-10-31"); // 3:59 a.m. EST, fall back
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("treats 10 p.m. and 1 a.m. as evening, but not noon", () => {
    expect(isEvening(new Date("2026-01-16T03:00:00Z"), tz)).toBe(true);
    expect(isEvening(new Date("2026-01-16T06:00:00Z"), tz)).toBe(true);
    expect(isEvening(new Date("2026-01-15T17:00:00Z"), tz)).toBe(false);
  });
});

describe("the week", () => {
  const week = lastSevenDays([
    day("2026-01-15", { result: "done", beforeScroll: true }),
    day("2026-01-14", { result: "done", beforeScroll: false }),
    day("2026-01-13"),
    day("2026-01-12", { result: "not_started", beforeScroll: null }, { result: "done", beforeScroll: true }),
    day("2026-01-01", { result: "done", beforeScroll: true }),
  ], "2026-01-15");

  it("counts only steps finished before scrolling, inside seven days", () => {
    expect(week).toHaveLength(7);
    expect(week.filter((d) => d.counts).map((d) => d.key)).toEqual(["2026-01-12", "2026-01-15"]);
  });
  it("separates a missing record from a missed day", () => {
    expect(week.find((d) => d.key === "2026-01-13")!.status).toBe("no_record");
    expect(week.find((d) => d.key === "2026-01-11")!.status).toBe("no_plan");
  });
});
