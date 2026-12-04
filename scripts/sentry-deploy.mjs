// Marks a Cloudflare deploy in Sentry. Run after `wrangler deploy` succeeds, so Sentry never lists
// a deploy that didn't go out. Only the main branch counts; previews are not deploys.
// It never fails the deploy: a missing token or a Sentry error only prints a note.
const token = process.env.SENTRY_AUTH_TOKEN;
const release = process.env.WORKERS_CI_COMMIT_SHA;
const branch = process.env.WORKERS_CI_BRANCH;
// Same name the build gave its events (scripts/pages-env.mjs), so deploys and errors line up.
const environment = process.env.VITE_SENTRY_ENVIRONMENT || "cloudflare-staging";

if (!token || !release || branch !== "main") {
  console.log(
    "Sentry deploy not marked (needs SENTRY_AUTH_TOKEN and a main-branch Workers build).",
  );
} else {
  try {
    const response = await fetch(
      `https://de.sentry.io/api/0/organizations/prime-vanguard/releases/${release}/deploys/`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ environment }),
      },
    );
    console.log(
      response.ok
        ? `Marked release ${release} as deployed to ${environment} in Sentry.`
        : `Sentry deploy not marked: HTTP ${response.status}.`,
    );
  } catch (error) {
    console.log(`Sentry deploy not marked: ${error instanceof Error ? error.message : error}`);
  }
}
