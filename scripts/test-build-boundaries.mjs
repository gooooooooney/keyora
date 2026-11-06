import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { clientBoundaryGuard } from "./client-boundary-guard.ts";

const directory = await mkdtemp(join(tmpdir(), "keyora-boundary-"));
try {
  for (const path of [
    "src/web",
    "src/core",
    "src/worker",
    "src/adapters/demo",
  ]) {
    await mkdir(join(directory, path), { recursive: true });
  }
  await writeFile(
    join(directory, "index.html"),
    '<script type="module" src="/src/web/main.js"></script>',
  );
  await writeFile(
    join(directory, "src/web/main.js"),
    'import "../core/bridge.js";',
  );
  const compile = (demo) =>
    build({
      root: directory,
      configFile: false,
      logLevel: "silent",
      plugins: [clientBoundaryGuard({ demo })],
      build: { write: false },
    });
  await writeFile(
    join(directory, "src/worker/private.js"),
    'document.body.textContent = "server-only";',
  );
  await writeFile(
    join(directory, "src/core/bridge.js"),
    'import "../worker/private.js";',
  );
  await assert.rejects(compile(true), /Browser code cannot import src\/worker/);
  console.log("PASS: actual browser build rejects a transitive Worker import.");
  await writeFile(
    join(directory, "src/adapters/demo/data.js"),
    'document.body.textContent = "fake-secret";',
  );
  await writeFile(
    join(directory, "src/core/bridge.js"),
    'import "../adapters/demo/data.js";',
  );
  await assert.rejects(
    compile(false),
    /Production cannot include demo modules/,
  );
  console.log(
    "PASS: actual production build rejects a transitive demo import.",
  );
  await compile(true);
  console.log("PASS: the same demo import builds in demo mode.");
} finally {
  await rm(directory, { recursive: true, force: true });
}
