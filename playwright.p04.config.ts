import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e/auth",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4173",
    video: "on",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm preview",
    url: "http://127.0.0.1:4173/api/health",
    reuseExistingServer: false,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["iPhone 13"] } },
  ],
});
