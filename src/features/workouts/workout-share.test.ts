import { expect, test } from "vitest";
import { shareStreakLine, workoutShareContent } from "@/features/workouts/workout-share";
import type { WorkoutCompletion } from "@/features/workouts/workout-completion";

const receipt: WorkoutCompletion = {
  id: "s1",
  title: null,
  startedAt: "2026-11-20T15:00:00Z",
  finishedAt: "2026-11-20T16:05:00Z",
  durationSeconds: 3900,
  exercises: 4,
  loggedSets: 14,
  workingSets: 12,
  volumeKg: 4210.4,
  holdSeconds: 0,
  topSets: ["bench", "squat", "row", "press"].map((id, i) => ({
    exerciseId: id,
    name: id,
    nameAr: i === 0 ? "ضغط صدر" : null,
    weightKg: 60 + i * 10,
    reps: 8,
    e1rm: 0,
  })),
};

test("lists the first three exercises with their best set and a more count", () => {
  const card = workoutShareContent(receipt, {
    locale: "en",
    units: "metric",
    newBest: new Set(["squat"]),
  });
  expect(card.title).toBe("Workout");
  expect(card.date).toBe("20 Nov");
  expect(card.stats.map((s) => s.value)).toEqual(["1 h 5 min", "4210 kg", "12"]);
  expect(card.exercises).toEqual([
    { name: "bench", best: "60 kg × 8", newBest: false },
    { name: "squat", best: "70 kg × 8", newBest: true },
    { name: "row", best: "80 kg × 8", newBest: false },
  ]);
  expect(card.more).toBe(1);
});

test("date-only imports show their day and no duration; bodyweight work shows hold time, not 0 kg", () => {
  const card = workoutShareContent(
    { ...receipt, volumeKg: 0, holdSeconds: 90 },
    { locale: "en", units: "metric", activityDate: "2026-11-02" },
  );
  expect(card.date).toBe("2 Nov");
  expect(card.stats).toEqual([
    { label: "Hold", value: "90 s" },
    { label: "Working sets", value: "12" },
  ]);
  const none = workoutShareContent({ ...receipt, volumeKg: 0 }, { locale: "en", units: "metric" });
  expect(none.stats.map((s) => s.label)).toEqual(["Duration", "Working sets"]);
});

test("uses Arabic names and units where they exist", () => {
  const card = workoutShareContent(
    { ...receipt, title: "Push", durationSeconds: 1500, topSets: receipt.topSets!.slice(0, 2) },
    { locale: "ar", units: "imperial" },
  );
  expect(card.title).toBe("Push");
  expect(card.stats[0]!.value).toBe("25 دقيقة");
  expect(card.exercises[0]).toEqual({ name: "ضغط صدر", best: "132.28 lb × 8", newBest: false });
  expect(card.exercises[1]!.name).toBe("squat");
  expect(card.more).toBe(0);
});

test("the streak line shows only a running streak, in the member's language", () => {
  expect(shareStreakLine(0, "en")).toBeNull();
  expect(shareStreakLine(undefined, "ar")).toBeNull();
  expect(shareStreakLine(1, "en")).toBe("1-day streak");
  expect(shareStreakLine(12, "en")).toBe("12-day streak");
  expect(shareStreakLine(2, "ar")).toBe("التتابع: 2 يومان");
});
