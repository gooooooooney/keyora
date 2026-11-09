import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { clientBoundaryGuard } from "./scripts/client-boundary-guard.ts";

export default defineConfig(({ mode }) => {
  if (
    mode !== "demo" &&
    mode !== "production" &&
    mode !== "p03" &&
    mode !== "p04"
  ) {
    throw new Error(
      "Use --mode demo, --mode production or --mode p03/p04 explicitly.",
    );
  }
  return {
    plugins: [
      react(),
      cloudflare({
        configPath:
          mode === "p04"
            ? process.env.KEYORA_P04_DEPLOY === "1"
              ? "wrangler.p04.deploy.jsonc"
              : "wrangler.p04.jsonc"
            : mode === "p03"
              ? "wrangler.p03.jsonc"
              : "wrangler.jsonc",
      }),
      clientBoundaryGuard({ demo: mode === "demo" }),
    ],
    worker: { plugins: () => [clientBoundaryGuard({ demo: mode === "demo" })] },
    resolve: {
      alias: {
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
      port: 4173,
      strictPort: true,
      ...(process.env.KEYORA_P03_TLS_DIR
        ? {
            https: {
              key: readFileSync(
                join(process.env.KEYORA_P03_TLS_DIR, "key.pem"),
              ),
              cert: readFileSync(
                join(process.env.KEYORA_P03_TLS_DIR, "cert.pem"),
              ),
            },
          }
        : {}),
    },
  };
});
