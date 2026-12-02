import { expect, it, vi } from "vitest";

const captureFeedback = vi.fn();
vi.mock("@sentry/tanstackstart-react", () => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureFeedback,
  lastEventId: () => "abc123",
  flush: vi.fn(async () => true),
}));

import { initSentry, queueEarlyErrors, sendFeedback } from "./sentry";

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

it("sends scrubbed feedback and links only bug reports to the last error", async () => {
  expect(await sendFeedback({ kind: "idea", message: "x" })).toBe(false);
  vi.stubEnv("VITE_SENTRY_DSN", "https://key@o1.ingest.de.sentry.io/1");
  initSentry();
  const id = "123e4567-e89b-12d3-a456-426614174000";
  expect(await sendFeedback({ kind: "bug", message: `broken for ${id}`, name: "Ali" })).toBe(true);
  expect(captureFeedback).toHaveBeenLastCalledWith(
    expect.objectContaining({
      message: "broken for [id]",
      name: "Ali",
      tags: { kind: "bug" },
      associatedEventId: "abc123",
    }),
  );
  await sendFeedback({ kind: "idea", message: "more plates" });
  expect(captureFeedback.mock.lastCall?.[0].associatedEventId).toBeUndefined();
  vi.unstubAllEnvs();
});
