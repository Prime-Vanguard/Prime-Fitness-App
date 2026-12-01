import { expect, test } from "vitest";
import { activeSeconds, weekMinutes, weekStart } from "./cardio-target";
import type { CardioRecord } from "./model";

const row = (log_date: string, minutes: number, extra: Partial<CardioRecord> = {}) =>
  ({
    id: crypto.randomUUID(),
    member_id: crypto.randomUUID(),
    revision: 1,
    activity: "run",
    log_date,
    duration_seconds: minutes * 60,
    distance_m: null,
    incline_pct: null,
    resistance: null,
    heart_rate: null,
    notes: "",
    intervals: null,
    ...extra,
  }) as CardioRecord;

test("weeks start on Monday", () => {
  expect(weekStart("2026-12-07")).toBe("2026-12-07"); // Monday
  expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday
  expect(weekStart("2026-12-03")).toBe("2026-11-30"); // Thursday
});

test("week minutes count this week only, and HIIT counts work time", () => {
  const records = [
    row("2026-12-06", 60), // last Sunday: not this week
    row("2026-12-07", 30),
    row("2026-12-09", 25),
    row("2026-12-10", 40), // after "today": not counted
    row("2026-12-08", 20, {
      activity: "hiit",
      intervals: { work: 40, rest: 20, rounds: 15, prepare: 0 },
    }),
  ];
  expect(weekMinutes(records, "2026-12-09")).toBe(30 + 25 + 10);
});

test("HIIT counts work time and other cardio counts its full duration", () => {
  expect(activeSeconds(row("2026-12-07", 20))).toBe(1200);
  expect(
    activeSeconds(
      row("2026-12-07", 20, {
        activity: "hiit",
        intervals: { work: 40, rest: 20, rounds: 15, prepare: 10 },
      }),
    ),
  ).toBe(600);
});
