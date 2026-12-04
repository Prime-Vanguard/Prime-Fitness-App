import { scrubBreadcrumb, scrubEvent, scrubText, scrubUrl } from "./sentry-scrub";

// Loaded on demand so the SDK stays out of the first download. Errors reported while it
// loads wait on this promise; uncaught browser errors in that window (such as hydration errors)
// are queued below and sent once it is ready. Errors before initSentry() runs are not captured.
let sdk: Promise<typeof import("@sentry/tanstackstart-react")> | undefined;

const EARLY_LIMIT = 10;
/** Holds uncaught browser errors until the SDK's own handlers take over. */
export function queueEarlyErrors(): () => unknown[] {
  if (typeof window === "undefined") return () => [];
  const early: unknown[] = [];
  const keep = (error: unknown) => {
    if (early.length < EARLY_LIMIT) early.push(error);
  };
  const onError = (event: ErrorEvent) => keep(event.error ?? new Error(event.message));
  const onRejection = (event: PromiseRejectionEvent) => keep(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    return early;
  };
}

function environment(): string {
  // Static builds name their host (pages-staging, cloudflare-staging, cloudflare-preview).
  const named = import.meta.env["VITE_SENTRY_ENVIRONMENT"];
  if (named) return named;
  if (import.meta.env.MODE === "pages") return "pages-staging";
  return import.meta.env.PROD ? "production" : "development";
}

/**
 * Starts Sentry once per runtime (browser or Node SSR). Without a DSN this does nothing, so local
 * development, unit tests and builds without monitoring are unaffected.
 */
export function initSentry(): void {
  const dsn = import.meta.env["VITE_SENTRY_DSN"];
  if (sdk || !dsn) return;
  const takeEarlyErrors = queueEarlyErrors();
  sdk = import("@sentry/tanstackstart-react").then((Sentry) => {
    // Stop queueing before init installs the SDK's handlers, so no error is sent twice.
    const early = takeEarlyErrors();
    Sentry.init({
      dsn,
      environment: environment(),
      release: import.meta.env["VITE_SENTRY_RELEASE"] || undefined,
      // Health data and photos: collect no user info, cookies, headers, bodies, query strings or
      // local variables. The scrubber in sentry-scrub.ts is the second line of defence.
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
        stackFrameVariables: false,
      },
      maxBreadcrumbs: 30,
      // Trace/span payloads have their own transport and bypass beforeSend.
      // Keep them disabled until an independently tested span allowlist exists.
      tracesSampleRate: 0,
      tracesSampler: () => 0,
      beforeSend: (event, hint) => {
        const kept = scrubEvent(event, hint);
        // Remember only errors that are really sent, so a bug report never links a dropped one.
        if (kept?.event_id) lastError = { id: kept.event_id, at: Date.now() };
        return kept;
      },
      beforeBreadcrumb: scrubBreadcrumb,
    });
    for (const error of early)
      Sentry.captureException(error, { mechanism: { type: "onerror", handled: false } });
    return Sentry;
  });
}

/** Reports an error with a short code and counts only; never pass record contents or file names. */
export function reportError(
  error: unknown,
  context?: { area: string; code?: string; count?: number },
): void {
  void sdk?.then((Sentry) =>
    Sentry.withScope((scope) => {
      if (context) {
        scope.setTag("area", context.area);
        if (context.code) scope.setTag("code", context.code);
        if (context.count !== undefined) scope.setExtra("count", context.count);
      }
      Sentry.captureException(error);
    }),
  );
}

export type FeedbackKind = "bug" | "idea";
export type FeedbackResult = "sent" | "failed" | "wait";

let lastError: { id: string; at: number } | undefined;
let lastFeedbackAt = -Infinity;
const LINK_WINDOW_MS = 10 * 60_000;
export const FEEDBACK_COOLDOWN_MS = 30_000;
const DELIVERY_TIMEOUT_MS = 15_000;

/** Feedback goes through Sentry, so the form is offered only in builds that have a DSN. */
export function feedbackAvailable(): boolean {
  return Boolean(import.meta.env["VITE_SENTRY_DSN"]);
}

/**
 * Sends a member's report to Sentry User Feedback. Feedback events skip beforeSend, so text and
 * URL are scrubbed here. A bug report links to an error this tab sent in the last ten minutes.
 * "sent" means Sentry accepted it; a local drop (rate limit, quota) or no answer is "failed".
 */
export async function sendFeedback(input: {
  kind: FeedbackKind;
  message: string;
  name?: string | undefined;
  role: string;
}): Promise<FeedbackResult> {
  if (!sdk) return "failed";
  if (Date.now() - lastFeedbackAt < FEEDBACK_COOLDOWN_MS) return "wait";
  const Sentry = await sdk;
  const client = Sentry.getClient();
  if (!client) return "failed";
  const link =
    input.kind === "bug" && lastError && Date.now() - lastError.at < LINK_WINDOW_MS
      ? lastError.id
      : undefined;
  const id = crypto.randomUUID().replace(/-/g, "");
  const delivered = new Promise<"sent" | "failed" | "timeout">((resolve) => {
    const timer = setTimeout(() => finish("timeout"), DELIVERY_TIMEOUT_MS);
    const off = client.on("afterSendEvent", (event, response) => {
      if (event.event_id !== id) return;
      const ok = !!response.statusCode && response.statusCode < 300;
      finish(ok ? "sent" : "failed");
    });
    function finish(result: "sent" | "failed" | "timeout") {
      clearTimeout(timer);
      off();
      resolve(result);
    }
  });
  Sentry.captureFeedback(
    {
      message: scrubText(input.message),
      ...(input.name ? { name: input.name } : {}),
      url: scrubUrl(window.location.href),
      source: "app-menu",
      tags: { kind: input.kind, role: input.role },
      ...(link ? { associatedEventId: link } : {}),
    },
    { event_id: id },
  );
  const result = await delivered;
  // A timed-out send may still arrive, so it starts the cooldown too; a clear failure doesn't.
  if (result !== "failed") lastFeedbackAt = Date.now();
  return result === "sent" ? "sent" : "failed";
}

export function flushSentry(timeoutMs = 2000): Promise<boolean> {
  return sdk ? sdk.then((Sentry) => Sentry.flush(timeoutMs)) : Promise.resolve(true);
}
