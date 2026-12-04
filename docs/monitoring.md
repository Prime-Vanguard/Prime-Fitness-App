# Error monitoring (Sentry)

## Privacy hardening — 15 November 2026

The implementation now rebuilds events from an allowlist and drops user/request
details, arbitrary error text, filenames and extensible context. Only fixed
diagnostic codes/counts, numeric stack locations and safe transport status remain.
Tracing and router tracing integration are disabled until a separately tested
span privacy contract exists.
This supersedes the earlier scrubber/tracing description below; see the
[security checkpoint](readiness/security-remediation-2026-11-15.md) for evidence.

## Source maps and grouping — December 2026

Stack frames keep their file only when it is the app's own bundle (`https://…/assets/<name>.js`,
query removed), and `debug_meta` keeps only those files' debug ids. Every other file
(extensions, `blob:`, anything with an id in it) stays `[redacted]`. This lets Sentry apply the
uploaded source maps and group errors by code location, so each new bug is its own issue and
triggers the new-issue alert. Bundle names are build output and carry no member data.
Server frames keep only the part from `/.output/server/` on, so no machine path is sent.

Uncaught browser errors that happen while the SDK is still loading (such as hydration errors)
are queued, at most ten, and sent once it starts. No user is attached to events, so Sentry's
"Users impacted" stays 0; the event count is the measure to watch.

Errors go to the `prime-fitness-app` project in the `prime-vanguard` Sentry organisation, on the EU region (`de.sentry.io`). The free plan has no Session Replay, and the app does not use it: replays would record body photos, meals and measurements.

## How it works

- `src/lib/sentry.ts` starts Sentry once in the browser and in Node SSR. With no `VITE_SENTRY_DSN` it does nothing, so development, unit tests and local builds are unaffected.
- Browser errors are captured by the SDK's global handlers and by the router's `defaultOnCatch` (route error boundaries). Server errors are captured in `src/start.ts` and `src/server.ts`.
- `WorkoutSync` reports once per failure streak (four failed 15-second retries), never per attempt.
- Use `reportError(error, { area, code, count })` for deliberate reports. Pass codes and counts only, never record contents, names or file names.
- Any signed-in member can use "Send feedback" in the menu (`src/features/feedback/feedback-dialog.tsx`). It goes to Sentry User Feedback tagged `kind: bug` or `kind: idea`, with the page path. The item is hidden in builds without a DSN.
  - A bug report links to an error the tab sent in the last ten minutes, if any.
  - "Feedback sent" appears only after Sentry answers 2xx; a local drop (rate limit, quota) or no answer within 15 seconds shows a retry message.
  - One send per 30 seconds per tab, so a member can't flood the quota.

## Privacy

- `dataCollection` is set to collect no user info, cookies, headers, request bodies, query strings, database query data or local variables.
- `src/lib/sentry-scrub.ts` is the second line of defence (`beforeSend` and `beforeBreadcrumb`). It removes tokens, keys and member ids from text, keeps only origin and path of URLs, drops console breadcrumbs, drops the user entirely, and drops offline and aborted-request noise. It is covered by `src/lib/sentry-scrub.test.ts`.
- Feedback is the one exception: it carries the sender's display name, app role (tag `role`) and own words, and the form tells them so. No email is sent. Feedback events skip `beforeSend`, so `sendFeedback` scrubs the text and URL itself.
- The privacy page must name Sentry (EU region) as a processor, including for feedback. The founder approves that wording.

## Configuration

| Name                      | Where                                                      | Notes                                                                                                                                               |
| ------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_SENTRY_DSN`         | build environment; `config/pages-public.json` for Pages    | Public. Must be an EU ingest address.                                                                                                               |
| `VITE_SENTRY_RELEASE`     | CI (`github.sha`); Cloudflare uses `WORKERS_CI_COMMIT_SHA` | Groups errors by commit.                                                                                                                            |
| `VITE_SENTRY_ENVIRONMENT` | Optional; set by `scripts/pages-env.mjs`                   | `pages-staging`, `cloudflare-staging` (main) or `cloudflare-preview`. See [Cloudflare hosting](cloudflare-hosting.md).                              |
| `SENTRY_AUTH_TOKEN`       | CI secret only, never `VITE_`                              | Uploads source maps at build time; the Pages workflow marks the `pages-staging` deploy only after publishing succeeds. Without it, neither happens. |

The Vite plugin uploads hidden source maps and deletes them afterwards. `scripts/check-pages-output.mjs` fails the Pages build if a `.map` file, an auth token or a Sentry token marker is in `dist/client`.

## Alerts

- "Send a notification for high priority issues" (default) emails about high-priority new issues.
- "Email on new member feedback" emails active members when a new feedback issue arrives.

Sentry's feedback spam filter is on. It archived test messages ("test… please ignore") but let a real report through. Check the archived feedback view now and then so a real report that was misjudged isn't missed.
