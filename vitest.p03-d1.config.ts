import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { d1Databases: { KEYORA_DB: "keyora-acceptance" } },
    }),
  ],
  test: { include: ["tests/acceptance/p03/d1.test.ts"] },
});
