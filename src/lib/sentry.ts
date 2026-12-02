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
      beforeSend: scrubEvent,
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

/**
 * Sends a member's report to Sentry User Feedback. Feedback events skip beforeSend, so text and
 * URL are scrubbed here. A bug report links to the last error this tab sent, if any.
 * Resolves false when monitoring is off or sending did not finish.
 */
export async function sendFeedback(input: {
  kind: FeedbackKind;
  message: string;
  name?: string | undefined;
  email?: string | undefined;
}): Promise<boolean> {
  if (!sdk) return false;
  const Sentry = await sdk;
  const lastError = input.kind === "bug" ? Sentry.lastEventId() : undefined;
  Sentry.captureFeedback({
    message: scrubText(input.message),
    ...(input.name ? { name: input.name } : {}),
    ...(input.email ? { email: input.email } : {}),
    url: scrubUrl(window.location.href),
    source: "app-menu",
    tags: { kind: input.kind },
    ...(lastError ? { associatedEventId: lastError } : {}),
  });
  return Sentry.flush(5000);
}

export function flushSentry(timeoutMs = 2000): Promise<boolean> {
  return sdk ? sdk.then((Sentry) => Sentry.flush(timeoutMs)) : Promise.resolve(true);
}
