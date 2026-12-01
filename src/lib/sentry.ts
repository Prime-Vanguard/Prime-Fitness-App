import { scrubBreadcrumb, scrubEvent } from "./sentry-scrub";

// Loaded on demand so the SDK stays out of the first download. Errors reported while it
// loads wait on this promise; errors thrown before initSentry() runs are not captured.
let sdk: Promise<typeof import("@sentry/tanstackstart-react")> | undefined;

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
  sdk = import("@sentry/tanstackstart-react").then((Sentry) => {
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
      beforeSendTransaction: () => null,
      beforeSend: scrubEvent,
      beforeBreadcrumb: scrubBreadcrumb,
    });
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

export function setSentryMember(id: string | null): void {
  void sdk?.then((Sentry) => Sentry.setUser(id ? { id } : null));
}

export function flushSentry(timeoutMs = 2000): Promise<boolean> {
  return sdk ? sdk.then((Sentry) => Sentry.flush(timeoutMs)) : Promise.resolve(true);
}
