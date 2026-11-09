import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const outputDirectory = "docs/evidence/p03";
mkdirSync(outputDirectory, { recursive: true });
const sourceFiles = spawnSync(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    "src",
    "migrations",
  ],
  { encoding: "utf8" },
)
  .stdout.trim()
  .split("\n")
  .filter(Boolean)
  .sort();
const sourceHash = createHash("sha256");
for (const file of sourceFiles) {
  sourceHash.update(file).update("\0").update(readFileSync(file)).update("\0");
}
const complete = process.argv.includes("--complete");
const commands = [
  { name: "check", args: ["check"] },
  { name: "unit", args: ["test:unit"] },
  { name: "integration", args: ["test:integration"] },
  { name: "vectors", args: ["test:vectors"] },
  ...(complete
    ? [
        { name: "boundaries", args: ["test:boundaries"] },
        { name: "build-production", args: ["build:production"] },
      ]
    : []),
  { name: "build", args: ["build"] },
  {
    name: "acceptance-d1",
    args: ["exec", "vitest", "run", "--config", "vitest.p03-d1.config.ts"],
  },
  {
    name: "acceptance-backup",
    args: ["exec", "vitest", "run", "--config", "vitest.p03-backup.config.ts"],
  },
  ...(complete
    ? [
        { name: "e2e", args: ["test:e2e", "--workers=2"] },
        { name: "build-p03", args: ["build:p03"] },
        {
          name: "migrate-p03",
          args: [
            "exec",
            "wrangler",
            "d1",
            "migrations",
            "apply",
            "KEYORA_DB",
            "--local",
            "--config",
            "wrangler.p03.jsonc",
          ],
        },
        {
          name: "p03-browser",
          args: [
            "exec",
            "playwright",
            "test",
            "--config",
            "playwright.p03.config.ts",
          ],
        },
      ]
    : []),
];
const report = {
  startedAt: new Date().toISOString(),
  head: spawnSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).stdout.trim(),
  sourceSha256: sourceHash.digest("hex"),
  sourceFiles,
  node: process.version,
  platform: `${process.platform}/${process.arch}`,
  commands: [],
};
for (const command of commands) {
  const result = spawnSync("pnpm", command.args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: 180_000,
    env: { ...process.env, NO_COLOR: "1" },
  });
  const log = join(outputDirectory, `${command.name}.log`);
  writeFileSync(
    log,
    `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? `\n${result.error.message}\n` : ""}`,
  );
  report.commands.push({
    command: ["pnpm", ...command.args],
    exitCode: result.status,
    signal: result.signal,
    log,
  });
  console.log(
    `${command.name}: ${result.status === 0 ? "PASS" : "FAIL"} (${log})`,
  );
}
writeFileSync(
  join(outputDirectory, "acceptance.json"),
  `${JSON.stringify(report, null, 2)}\n`,
);
if (report.commands.some((command) => command.exitCode !== 0))
  process.exitCode = 1;
