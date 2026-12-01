import { expect, test } from "vitest";
import { partialMatchKey } from "@tanstack/react-query";
import { qk, workoutHistoryKeys } from "./query-keys";

test("history pages share one entry and every history key refreshes them", () => {
  expect(qk.sessionPage("u", 0)).toEqual(qk.sessionPage("u", 0, undefined, undefined, undefined));
  expect(qk.sessionPage("u", 0)).toHaveLength(6);
  expect(partialMatchKey(qk.sessionPage("u", 2, "bench"), workoutHistoryKeys("u")[0]!)).toBe(true);
  expect(partialMatchKey(qk.sessionPage("v", 0), workoutHistoryKeys("u")[0]!)).toBe(false);
});
