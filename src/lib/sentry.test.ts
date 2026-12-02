import { expect, it } from "vitest";

import { queueEarlyErrors } from "./sentry";

it("queues uncaught errors until the SDK is ready, at most ten, then stops listening", () => {
  const take = queueEarlyErrors();
  const first = new Error("hydration");
  window.dispatchEvent(new ErrorEvent("error", { error: first }));
  for (let i = 0; i < 12; i++) window.dispatchEvent(new ErrorEvent("error", { message: `e${i}` }));
  const early = take();
  expect(early).toHaveLength(10);
  expect(early[0]).toBe(first);
  window.dispatchEvent(new ErrorEvent("error", { message: "after" }));
  expect(early).toHaveLength(10);
});
