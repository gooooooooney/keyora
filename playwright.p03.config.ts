import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const remote = process.env.KEYORA_P03_BASE_URL;
if (remote && remote !== "https://kryora.gooney.app")
  throw new Error("Remote P03 tests only support the isolated test domain.");
const tls = mkdtempSync(join(tmpdir(), "keyora-p03-tls-"));
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    join(tls, "key.pem"),
    "-out",
    join(tls, "cert.pem"),
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
  ],
  { stdio: "ignore" },
);

export default defineConfig({
  testDir: "./tests/p03-browser",
  timeout: 120_000,
  expect: { timeout: 60_000 },
  workers: 1,
  retries: 0,
  use: { baseURL: remote ?? "https://127.0.0.1:4173", ignoreHTTPSErrors: true },
  webServer: remote
    ? undefined
    : {
        command: "pnpm preview",
        url: "https://127.0.0.1:4173/api/health",
        ignoreHTTPSErrors: true,
        env: { KEYORA_P03_TLS_DIR: tls },
        reuseExistingServer: false,
        timeout: 60_000,
      },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "webkit", use: devices["iPhone 13"] },
  ],
});
