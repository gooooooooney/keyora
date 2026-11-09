import { readFile } from "node:fs/promises";
import { getPlatformProxy } from "wrangler";
import { emailSchema } from "../src/contracts/auth.ts";
import { provisionAccount } from "../src/worker/auth/provision.ts";

const [emailInput, passwordFile, target = "local"] = process.argv.slice(2);
if (!emailInput || !passwordFile || !["local", "remote"].includes(target)) {
  console.error(
    "Usage: node scripts/bootstrap-p04.mjs <email> <private-password-file> [local|remote]",
  );
  process.exit(1);
}
let proxy;
try {
  const email = emailSchema.parse(emailInput);
  const password = (await readFile(passwordFile, "utf8")).replace(/\r?\n$/, "");
  if (password.length < 7 || password.length > 128)
    throw new Error("Invalid input");
  proxy = await getPlatformProxy({
    configPath:
      target === "remote" ? "wrangler.p04.deploy.jsonc" : "wrangler.p04.jsonc",
    remoteBindings: target === "remote",
    persist: target === "remote" ? false : { path: ".wrangler/state/v3" },
  });
  const db = proxy.env.KEYORA_DB;
  const existing = await db
    .prepare(
      "SELECT u.email FROM auth_access a JOIN auth_user u ON u.id=a.userId WHERE a.role='superadmin'",
    )
    .first();
  if (existing) {
    if (existing.email !== email) throw new Error("Already configured");
    console.log("Superadmin already exists. Password unchanged.");
  } else {
    await provisionAccount(db, {
      email,
      password,
      authority: { kind: "bootstrap" },
    });
    console.log(
      `${target} superadmin created. No password was printed or stored in project files.`,
    );
  }
} catch {
  console.error(
    "Superadmin initialization failed. Check migrations, input and existing accounts.",
  );
  process.exitCode = 1;
} finally {
  await proxy?.dispose();
}
