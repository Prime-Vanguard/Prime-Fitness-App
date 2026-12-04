# Cloudflare test host

The same static build as [GitHub Pages](github-pages.md), served from the root path by an
assets-only Cloudflare Worker (`wrangler.jsonc`). No app code runs on Cloudflare: the browser talks
to Supabase directly, exactly as on GitHub Pages. GitHub Pages keeps running until the Cloudflare
address is checked, then `pages.yml` and the subpath build are retired.

## How the build differs

- `PAGES_BASE=/` makes `npm run build:pages` build for the root path. Without it the base stays
  `/Prime-Fitness-App/` for GitHub Pages. `scripts/pages-base.mjs` validates it.
- `scripts/prepare-pages.mjs` writes `dist/client/_headers`. Cloudflare applies it and never serves
  it: the security headers from `src/lib/security-headers.ts`, `X-Robots-Tag: noindex`, and a
  one-year immutable cache for hashed files in `assets/`. Everything else uses Cloudflare's
  default (`max-age=0, must-revalidate`), so `index.html`, `sw.js` and the manifest are always
  checked for updates.
- Unknown paths (member detail pages, auth return URLs) get `404.html`, which is the app shell, so
  the app still routes them (`not_found_handling: 404-page`), exactly as on GitHub Pages. A missing
  JavaScript file from an older version stays a 404 instead of returning HTML.
  `/train` redirects to `/train/`, as on GitHub.
- Sentry: the release is `WORKERS_CI_COMMIT_SHA`, and the environment is `cloudflare-staging` for
  `main` and `cloudflare-preview` for other branches. `VITE_SENTRY_ENVIRONMENT` overrides it.
- Supabase URL, publishable key and Sentry DSN come from `config/pages-public.json`, as on GitHub
  Pages. Build variables with the same `VITE_` names override them, for example for a staging
  project later.

## One-time setup (founder)

1. **Workers & Pages → Create → Import a repository.** Authorise the Cloudflare GitHub app for
   `Prime-Vanguard/Prime-Fitness-App` only.
2. Build settings:
   - Build command: `npm run build:pages`
   - Deploy command: `npx wrangler@4 deploy && node scripts/sentry-deploy.mjs`
   - Preview builds: on for non-production branches (`npx wrangler@4 preview`, Cloudflare's default
     for new projects).
3. **Settings → Build → Build variables and secrets:**
   - `PAGES_BASE` = `/` (required)
   - `SENTRY_AUTH_TOKEN` as a **secret** (optional; uploads source maps and marks deploys). Set
     the value yourself in the dashboard.
4. **Cloudflare Access** (Zero Trust, free up to 50 users): protect the `workers.dev` address and
   the preview URLs with an allow-list of founder and staff emails.
5. **Supabase → Authentication → URL Configuration:** add
   `https://prime-fitness-app.<subdomain>.workers.dev/**` and the preview pattern
   `https://*-prime-fitness-app.<subdomain>.workers.dev/**` to the redirect allow-list.

## Check it locally

```sh
PAGES_BASE=/ npm run build:pages
npx wrangler@4 dev --port 3174 --ip 127.0.0.1
PAGES_BASE=/ PW_EXTERNAL_SERVER=1 npm run test:pages
```

In Git Bash on Windows, prefix the commands with `MSYS_NO_PATHCONV=1`, or `/` becomes a Windows path.

## Rolling back

**Workers & Pages → prime-fitness-app → Deployments:** pick the previous version and roll back.
It takes seconds and needs no PR. Members get the old version on their next update check.
