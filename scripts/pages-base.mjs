/**
 * The path the static build is served under: `/Prime-Fitness-App/` on GitHub Pages (the default)
 * and `/` on Cloudflare, where the build sets `PAGES_BASE=/`.
 */
export function pagesBase() {
  const base = process.env.PAGES_BASE || "/Prime-Fitness-App/";
  if (!/^\/(?:[\w-]+\/)*$/.test(base)) {
    throw new Error(
      "PAGES_BASE must start and end with a slash, for example / or /Prime-Fitness-App/.",
    );
  }
  return base;
}
