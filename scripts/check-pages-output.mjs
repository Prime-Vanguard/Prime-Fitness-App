import { access, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { pagesBase } from "./pages-base.mjs";
const root = "dist/client";
const base = pagesBase();
const publicEnv = Object.fromEntries(
  (await readFile(".env.pages.local", "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      JSON.parse(line.slice(line.indexOf("=") + 1)),
    ]),
);
const expected = [publicEnv.VITE_SUPABASE_URL, publicEnv.VITE_SUPABASE_PUBLISHABLE_KEY];
const compiled = expected.map(() => false);
let count = 0;
async function check(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) await check(file);
    else {
      count++;
      if (file.endsWith(".map")) throw new Error(`Source map published in static output: ${file}`);
      if (/\.(html|js|json|webmanifest|css)$/.test(file)) {
        const text = await readFile(file, "utf8");
        if (file.endsWith(".js"))
          expected.forEach((value, index) => {
            compiled[index] ||= !!value && text.includes(value);
          });
        if (
          /sb_secret_[A-Za-z0-9_-]{15,}|SUPABASE_SERVICE_ROLE_KEY|SENTRY_AUTH_TOKEN|sntry[su]_[A-Za-z0-9+/=_-]{20,}|-----BEGIN (?:RSA )?PRIVATE KEY-----/.test(
            text,
          )
        ) {
          throw new Error(`Private credential marker found in static output: ${file}`);
        }
        for (const match of text.matchAll(/eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
          try {
            if (JSON.parse(Buffer.from(match[1], "base64url").toString()).role === "service_role") {
              throw new Error(`Privileged JWT found in static output: ${file}`);
            }
          } catch (error) {
            if (error.message.startsWith("Privileged JWT")) throw error;
          }
        }
      }
    }
  }
}
await check(root);
if (compiled.some((found) => !found)) {
  throw new Error(
    "The selected public backend configuration is missing from the compiled frontend.",
  );
}
const html = await readFile(join(root, "index.html"), "utf8");
for (const match of html.matchAll(/(?:src|href)="(\/[^"\s]+)"/g)) {
  // At the root base every path matches, so also reject one still built for the GitHub prefix.
  if (!match[1].startsWith(base) || (base === "/" && match[1].startsWith("/Prime-Fitness-App/")))
    throw new Error(`Asset path doesn't match the ${base} base in Pages shell: ${match[1]}`);
}
// A missing precache entry makes the service worker install fail, so offline use breaks.
const worker = await readFile(join(root, "sw.js"), "utf8");
const precache = JSON.parse(worker.match(/const ASSETS = (\[[^\]]*\]);/)?.[1] ?? "null");
if (!Array.isArray(precache) || !precache.length) throw new Error("No precache list in sw.js.");
for (const path of precache) {
  const file = join(root, path.slice(base.length));
  try {
    await access((await stat(file)).isDirectory() ? join(file, "index.html") : file);
  } catch {
    throw new Error(`Service worker precaches a file that isn't published: ${path}`);
  }
}
console.log(
  `Checked ${count} public output files for credential markers and scoped shell assets, and ${precache.length} precache entries.`,
);
