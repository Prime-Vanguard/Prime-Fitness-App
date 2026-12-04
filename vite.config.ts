import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";
import { pwaAssets } from "./scripts/pwa-plugin";

export default defineConfig(({ command, mode }) => {
  const pages = mode === "pages";
  // Keep private backend variables in the development server environment.
  // Vite handles public VITE_* values without exposing server credentials.
  if (command === "serve") {
    const serverEnv = loadEnv(mode, process.cwd(), "SUPABASE_");
    for (const [key, value] of Object.entries(serverEnv)) {
      process.env[key] ??= value;
    }
  }

  // Source maps are uploaded only when a build has a Sentry auth token (CI secret, never VITE_).
  // The plugin uses hidden maps and deletes them after upload, so none are published or served.
  const sentryToken =
    process.env["SENTRY_AUTH_TOKEN"] ||
    loadEnv(mode, process.cwd(), "SENTRY_")["SENTRY_AUTH_TOKEN"];

  // Same rule as scripts/pages-base.mjs, for builds started without npm run build:pages.
  const pagesBase = process.env["PAGES_BASE"] || "/Prime-Fitness-App/";
  if (pages && !/^\/(?:[\w-]+\/)*$/.test(pagesBase))
    throw new Error(
      "PAGES_BASE must start and end with a slash, for example / or /Prime-Fitness-App/.",
    );

  return {
    base: pages ? pagesBase : "/",
    server: { port: 3000 },
    resolve: {
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@tanstack/query-core"],
    },
    plugins: [
      pwaAssets(),
      tailwindcss(),
      tsconfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        ...(pages ? { spa: { enabled: true } } : {}),
        server: { entry: "server" },
        importProtection: {
          behavior: "error",
          client: { files: ["**/server/**"], specifiers: ["server-only"] },
        },
      }),
      ...(command === "build" && !pages ? [nitro({ preset: "node-server" })] : []),
      react(),
      // Must stay last. Prime Vanguard's Sentry organisation lives in the EU region.
      ...(command === "build" && sentryToken
        ? [
            sentryTanstackStart({
              org: "prime-vanguard",
              project: "prime-fitness-app",
              authToken: sentryToken,
              sentryUrl: "https://de.sentry.io",
              ...(process.env["VITE_SENTRY_RELEASE"]
                ? {
                    // The deploy is marked after publishing (pages.yml, scripts/sentry-deploy.mjs).
                    release: { name: process.env["VITE_SENTRY_RELEASE"] },
                  }
                : {}),
              // Explicit, so no source map is ever published even if the plugin's default changes.
              sourcemaps: { filesToDeleteAfterUpload: ["./dist/**/*.map", "./.output/**/*.map"] },
              autoInstrumentMiddleware: false,
              telemetry: false,
            }),
          ]
        : []),
    ],
  };
});
