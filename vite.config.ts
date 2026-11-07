import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { clientBoundaryGuard } from "./scripts/client-boundary-guard.ts";

export default defineConfig(({ mode }) => {
  if (mode !== "demo" && mode !== "production") {
    throw new Error("Use --mode demo or --mode production explicitly.");
  }
  return {
    plugins: [
      react(),
      cloudflare(),
      clientBoundaryGuard({ demo: mode === "demo" }),
    ],
    resolve: {
      alias: {
        "#app-entry": fileURLToPath(
          new URL(
            `./src/web/app/${mode === "demo" ? "demo" : "production"}-app.tsx`,
            import.meta.url,
          ),
        ),
      },
    },
    build: { sourcemap: false },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
  };
});
