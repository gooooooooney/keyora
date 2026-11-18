import { defineConfig, devices } from "@playwright/test";
import { p05Origin } from "./tests/e2e/sync/environment";

if (!process.env.KEYORA_P05_RUN_ROOT || !process.env.KEYORA_P05_TEST_CONFIG)
  throw new Error("Run P05 browser checks with pnpm test:e2e:sync.");

const reportProject = process.env.KEYORA_P05_REPORT_PROJECT;
export default defineConfig({
  ...(reportProject ? { outputDir: `test-results/${reportProject}` } : {}),
  testDir: "./tests/e2e/sync",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: `docs/evidence/p05-completion/results-${process.env.KEYORA_P05_PERF === "1" ? "performance" : process.env.KEYORA_P05_RECORD === "1" ? "recording" : "browser"}${reportProject ? `-${reportProject}` : ""}.json`,
      },
    ],
  ],
  use: {
    baseURL: p05Origin,
    ignoreHTTPSErrors: true,
    screenshot: "only-on-failure",
    video:
      process.env.KEYORA_P05_PERF === "1"
        ? "off"
        : { mode: "on", size: { width: 1280, height: 800 } },
  },
  webServer: {
    command: "pnpm exec vite preview --mode p05 --host 127.0.0.1 --port 4175",
    url: `${p05Origin}/api/health`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "webkit", use: devices["iPhone 13"] },
  ],
});
