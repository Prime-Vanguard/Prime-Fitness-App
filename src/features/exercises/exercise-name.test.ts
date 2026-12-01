import { expect, test } from "vitest";
import { displayName } from "./exercise-name";

test("title-cases lowercase catalogue names only", () => {
  expect(displayName("barbell incline bench press")).toBe("Barbell Incline Bench Press");
  expect(displayName("pull up (neutral grip)")).toBe("Pull Up (Neutral Grip)");
  expect(displayName("3/4 sit-up")).toBe("3/4 Sit-Up");
  expect(displayName("DB press")).toBe("DB press");
  expect(displayName("بنش برس")).toBe("بنش برس");
  expect(displayName(null)).toBeUndefined();
});
