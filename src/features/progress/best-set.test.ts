import { expect, test } from "vitest";
import { bestWorkingSet } from "@/features/progress/records";

test("timed sets rank by duration even when they carry weight", () => {
  const rows = [
    { id: "a", weight_kg: 10, reps: null, duration_seconds: 30 },
    { id: "b", weight_kg: 10, reps: null, duration_seconds: 60 },
  ];
  expect(bestWorkingSet(rows)?.id).toBe("b");
});

test("a loaded set beats more bodyweight reps", () => {
  const rows = [
    { id: "bodyweight", weight_kg: null, reps: 12 },
    { id: "loaded", weight_kg: 5, reps: 5 },
  ];
  expect(bestWorkingSet(rows)?.id).toBe("loaded");
  // Numeric columns can arrive as strings; a zero load is still bodyweight.
  expect(
    bestWorkingSet([
      { id: "zero", weight_kg: "0.00", reps: 5 },
      { id: "bodyweight", weight_kg: null, reps: 15 },
    ])?.id,
  ).toBe("bodyweight");
});

test("loaded sets compare by e1RM and warm-ups never count", () => {
  const rows = [
    { id: "warmup", set_role: "warmup", weight_kg: 120, reps: 5 },
    { id: "heavy", weight_kg: 100, reps: 3 },
    { id: "volume", weight_kg: 90, reps: 10 },
  ];
  expect(bestWorkingSet(rows)?.id).toBe("volume");
  expect(bestWorkingSet([{ id: "w", set_role: "warmup", weight_kg: 50, reps: 5 }])).toBeUndefined();
});
