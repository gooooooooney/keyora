import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { clientBoundaryGuard } from "./scripts/client-boundary-guard.ts";

export default defineConfig(({ mode }) => {
  if (
    mode !== "demo" &&
    mode !== "production" &&
    mode !== "p03" &&
    mode !== "p04" &&
    mode !== "p05"
  ) {
    throw new Error("Use --mode demo, production, p03, p04 or p05 explicitly.");
  }
  if (
    mode === "p05" &&
    (!process.env.KEYORA_P05_TEST_CONFIG || !process.env.KEYORA_P05_STATE)
  )
    throw new Error("P05 mode requires the isolated test environment script.");
  return {
    ...(mode === "p05" && process.env.KEYORA_P05_TEST_CONFIG
      ? { envDir: dirname(process.env.KEYORA_P05_TEST_CONFIG) }
      : {}),
    plugins: [
      react(),
      tailwindcss(),
      cloudflare({
        configPath:
          mode === "p05"
            ? process.env.KEYORA_P05_TEST_CONFIG
            : mode === "p04"
              ? process.env.KEYORA_P04_DEPLOY === "1"
                ? "wrangler.p04.deploy.jsonc"
                : "wrangler.p04.jsonc"
              : mode === "p03"
                ? "wrangler.p03.jsonc"
                : "wrangler.jsonc",
        ...(mode === "p05"
          ? {
              persistState: { path: process.env.KEYORA_P05_STATE ?? "" },
              remoteBindings: false,
            }
          : {}),
      }),
      clientBoundaryGuard({ demo: mode === "demo" }),
    ],
    worker: { plugins: () => [clientBoundaryGuard({ demo: mode === "demo" })] },
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
        "#app-entry": fileURLToPath(
          new URL(
            `./src/web/app/${mode === "demo" ? "demo" : mode === "p03" ? "p03" : "production"}-app.tsx`,
            import.meta.url,
          ),
        ),
      },
    },
    build: { sourcemap: false },
    server: { port: 5173, strictPort: true },
    preview: {
      port: mode === "p05" ? 4175 : 4173,
      strictPort: true,
      ...(process.env.KEYORA_P05_TLS_DIR || process.env.KEYORA_P03_TLS_DIR
        ? {
            https: {
              key: readFileSync(
                join(
                  process.env.KEYORA_P05_TLS_DIR ??
                    process.env.KEYORA_P03_TLS_DIR ??
                    "",
                  "key.pem",
                ),
              ),
              cert: readFileSync(
                join(
                  process.env.KEYORA_P05_TLS_DIR ??
                    process.env.KEYORA_P03_TLS_DIR ??
                    "",
                  "cert.pem",
                ),
              ),
            },
          }
        : {}),
    },
  };
});
