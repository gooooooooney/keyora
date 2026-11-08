import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { d1Databases: { KEYORA_DB: "keyora-test" } },
    }),
  ],
  test: { include: ["tests/integration/**/*.test.ts"] },
});
