import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { prepareP05Environment } from "./p05-test-environment.mjs";

async function sourceDigest() {
  const files = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files.push(path);
    }
  }
  for (const directory of ["src", "migrations", "tests", "scripts"])
    await walk(directory);
  files.push(
    "package.json",
    "pnpm-lock.yaml",
    "vite.config.ts",
    "wrangler.p05.jsonc",
    "playwright.p05.config.ts",
  );
  const digest = createHash("sha256");
  for (const path of files.sort()) {
    digest.update(path);
    digest.update("\0");
    digest.update(await readFile(path));
    digest.update("\0");
  }
  return digest.digest("hex");
}

const mode =
  process.env.KEYORA_P05_PERF === "1"
    ? "performance"
    : process.env.KEYORA_P05_RECORD === "1"
      ? "recording"
      : "browser";
const directory = "docs/evidence/p05-completion";
await mkdir(directory, { recursive: true });
const startedAt = new Date().toISOString();
const before = await sourceDigest();
const commands = [];
const browserArgs = process.argv.slice(2);
const browserProjects = browserArgs.some(
  (arg) => arg === "--project" || arg.startsWith("--project="),
)
  ? [null]
  : ["chromium", "webkit"];
async function execute(args, env) {
  const command = { args, startedAt: new Date().toISOString(), exitCode: null };
  commands.push(command);
  await new Promise((resolve, reject) => {
    const child = spawn("pnpm", args, {
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      command.exitCode = code;
      if (code === 0) resolve();
      else reject(new Error(`P05 command failed (${signal ?? code}).`));
    });
  });
}
let passed = false;
try {
  for (const project of browserProjects) {
    const environment = await prepareP05Environment();
    try {
      const env = {
        ...environment.env,
        ...(project ? { KEYORA_P05_REPORT_PROJECT: project } : {}),
      };
      await execute(["exec", "vite", "build", "--mode", "p05"], env);
      await execute(
        [
          "exec",
          "playwright",
          "test",
          "--config",
          "playwright.p05.config.ts",
          ...browserArgs,
          ...(project ? ["--project", project] : []),
        ],
        env,
      );
    } finally {
      await environment.dispose();
    }
  }
  passed = true;
} finally {
  const after = await sourceDigest();
  await writeFile(
    `${directory}/runtime-${mode}.json`,
    `${JSON.stringify({ mode, startedAt, finishedAt: new Date().toISOString(), sourceSha256: before, finalSourceSha256: after, sourceChangedDuringRun: before !== after, passed, commands, runtime: "Built Cloudflare Worker and browser assets, isolated fictional local D1, self-signed localhost HTTPS. Real .env/.dev.vars and user database state are not loaded by the p05 mode.", tls: "Only the local self-signed certificate is ignored by browser checks; no deployed TLS policy is changed." }, null, 2)}\n`,
  );
}
