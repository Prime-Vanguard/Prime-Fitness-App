import { afterAll, expect, it, vi } from "vitest";
import type { ErrorEvent } from "@sentry/tanstackstart-react";

type Hook = (event: { event_id?: string }, response: { statusCode?: number | undefined }) => void;
const hooks = new Set<Hook>();
let status: number | undefined = 200;
let options: { beforeSend: (event: ErrorEvent, hint: object) => ErrorEvent | null };
const captureFeedback = vi.fn((_params: object, hint: { event_id: string }) => {
  const id = hint.event_id;
  queueMicrotask(() => hooks.forEach((hook) => hook({ event_id: id }, { statusCode: status })));
  return id;
});
vi.mock("@sentry/tanstackstart-react", () => ({
  init: (opts: typeof options) => (options = opts),
  captureException: vi.fn(),
  captureFeedback,
  getClient: () => ({
    on: (_: string, hook: Hook) => (hooks.add(hook), () => hooks.delete(hook)),
  }),
}));

import { FEEDBACK_COOLDOWN_MS, initSentry, queueEarlyErrors, sendFeedback } from "./sentry";

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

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

it("sends scrubbed feedback, reports real delivery, links recent errors and cools down", async () => {
  expect(await sendFeedback({ kind: "idea", message: "x", role: "member" })).toBe("failed");
  vi.stubEnv("VITE_SENTRY_DSN", "https://key@o1.ingest.de.sentry.io/1");
  initSentry();
  vi.useFakeTimers({ toFake: ["Date"] });

  // A dropped send (rate limit, quota) has no 2xx answer and may be retried at once.
  status = undefined;
  expect(await sendFeedback({ kind: "idea", message: "more plates", role: "member" })).toBe(
    "failed",
  );
  status = 200;

  const errorId = "a".repeat(32);
  options.beforeSend({ event_id: errorId, type: undefined } as ErrorEvent, {});
  const id = "123e4567-e89b-12d3-a456-426614174000";
  expect(
    await sendFeedback({
      kind: "bug",
      message: `broken for ${id}`,
      name: "Ali",
      role: "pod_leader",
    }),
  ).toBe("sent");
  expect(captureFeedback).toHaveBeenLastCalledWith(
    expect.objectContaining({
      message: "broken for [id]",
      name: "Ali",
      tags: { kind: "bug", role: "pod_leader" },
      associatedEventId: errorId,
    }),
    expect.anything(),
  );
  expect(captureFeedback.mock.lastCall?.[0]).not.toHaveProperty("email");
  expect(await sendFeedback({ kind: "idea", message: "again", role: "member" })).toBe("wait");

  // Past the cooldown, and with the error now old, a bug report carries no link.
  vi.setSystemTime(Date.now() + 11 * 60_000 + FEEDBACK_COOLDOWN_MS);
  expect(await sendFeedback({ kind: "bug", message: "later problem", role: "member" })).toBe(
    "sent",
  );
  expect(captureFeedback).toHaveBeenLastCalledWith(
    expect.not.objectContaining({ associatedEventId: expect.anything() }),
    expect.anything(),
  );
});
