import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { getPlatformProxy } from "wrangler";
import { provisionAccount } from "../src/worker/auth/provision.ts";
import { p05Admin } from "../tests/e2e/sync/environment.ts";

const run = promisify(execFile);
export async function prepareP05Environment() {
  const root = await mkdtemp(join(tmpdir(), "keyora-p05-browser-"));
  try {
    const state = join(root, "state");
    const tls = join(root, "tls");
    await mkdir(tls);
    const template = JSON.parse(await readFile("wrangler.p05.jsonc", "utf8"));
    template.main = resolve("src/worker/index.ts");
    template.$schema = resolve("node_modules/wrangler/config-schema.json");
    template.d1_databases[0].migrations_dir = resolve("migrations");
    const config = join(root, "wrangler.json");
    await writeFile(config, JSON.stringify(template, null, 2));
    await run("openssl", [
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
    ]);
    process.env.WRANGLER_SEND_METRICS = "false";
    process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = "false";
    process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV = "false";
    const proxy = await getPlatformProxy({
      configPath: config,
      persist: { path: join(state, "v3") },
      remoteBindings: false,
    });
    try {
      for (const file of (await readdir("migrations"))
        .filter((name) => name.endsWith(".sql"))
        .sort()) {
        const sql = await readFile(join("migrations", file), "utf8");
        for (const statement of sql
          .split(";")
          .map((part) => part.trim())
          .filter(Boolean))
          await proxy.env.KEYORA_DB.prepare(statement).run();
      }
      await provisionAccount(proxy.env.KEYORA_DB, {
        ...p05Admin,
        authority: { kind: "bootstrap" },
      });
    } finally {
      await proxy.dispose();
    }
    return {
      root,
      env: {
        KEYORA_P05_RUN_ROOT: root,
        KEYORA_P05_TEST_CONFIG: config,
        KEYORA_P05_STATE: state,
        KEYORA_P05_TLS_DIR: tls,
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
        CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
        WRANGLER_SEND_METRICS: "false",
      },
      async dispose() {
        await rm(root, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}
