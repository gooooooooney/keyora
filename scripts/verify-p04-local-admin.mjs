import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { getPlatformProxy } from "wrangler";

const [email, passwordFile] = process.argv.slice(2);
if (!email || !passwordFile)
  throw new Error("Provide email and private password file.");
const output = resolve(".wrangler/p04-admin-check.mjs");
let proxy;
try {
  await build({
    entryPoints: ["src/worker/index.ts"],
    outfile: output,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    logLevel: "silent",
  });
  const app = (await import(pathToFileURL(output).href)).default;
  proxy = await getPlatformProxy({
    configPath: "wrangler.p04.jsonc",
    persist: { path: ".wrangler/state/v3" },
  });
  const origin = "https://localhost:4173";
  const bindings = {
    ...proxy.env,
    AUTH_SECRET: randomBytes(32).toString("hex"),
    AUTH_ORIGIN: origin,
  };
  const password = (await readFile(passwordFile, "utf8")).replace(/\r?\n$/, "");
  const response = await app.request(
    `${origin}/api/v1/auth/sign-in/email`,
    {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    },
    bindings,
  );
  assert.equal(response.status, 200, "configured superadmin can log in");
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "login creates a cookie");
  const session = await app.request(
    `${origin}/api/v1/auth/get-session`,
    { headers: { cookie } },
    bindings,
  );
  assert.deepEqual(await session.json(), {
    user: { email, role: "superadmin" },
    vault: "locked",
  });
  const logout = await app.request(
    `${origin}/api/v1/auth/sign-out`,
    {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: "{}",
    },
    bindings,
  );
  assert.equal(logout.status, 200);
  console.log(
    "Configured local superadmin login, role, locked state and logout passed.",
  );
} catch {
  console.error(
    "Local superadmin verification failed. No credentials were printed.",
  );
  process.exitCode = 1;
} finally {
  await proxy?.dispose();
  await rm(output, { force: true });
}
