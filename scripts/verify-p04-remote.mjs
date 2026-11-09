import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { getPlatformProxy } from "wrangler";
import { invitationResultSchema } from "../src/contracts/auth.ts";

const base = "https://keyora.gooney.app";
const email = "gooney.me@gmail.com";
const passwordFile = process.argv[2];
if (!passwordFile)
  throw new Error("Provide a private administrator password file.");
const directory =
  process.env.KEYORA_P04_EVIDENCE_DIR ?? "docs/evidence/p04-deployment";
const checks = [];
let browser;
let proxy;
let fixtureEmail;
let rootCookie;
function cookie(response) {
  const result = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(result, "session cookie exists");
  return result;
}
async function request(path, body, session) {
  return fetch(`${base}/api/v1/auth${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      origin: base,
      "content-type": "application/json",
      ...(session ? { cookie: session } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "error",
  });
}
function passed(name) {
  checks.push({ name, status: "passed" });
}
try {
  await mkdir(directory, { recursive: true });
  const password = (await readFile(passwordFile, "utf8")).replace(/\r?\n$/, "");
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok", service: "keyora" });
  passed("HTTPS health");
  const login = await request("/sign-in/email", { email, password });
  assert.equal(login.status, 200, "administrator login succeeds");
  assert.match(login.headers.get("set-cookie"), /HttpOnly/i);
  assert.match(login.headers.get("set-cookie"), /Secure/);
  assert.match(login.headers.get("set-cookie"), /SameSite=Strict/i);
  assert.deepEqual(await login.json(), { success: true });
  rootCookie = cookie(login);
  const account = await request("/get-session", undefined, rootCookie);
  assert.deepEqual(await account.json(), {
    user: { email, role: "superadmin" },
    vault: "locked",
  });
  passed("administrator role, secure cookie and locked vault");
  const crossSite = await fetch(`${base}/api/v1/auth/admin/invite`, {
    method: "POST",
    headers: {
      origin: "https://other.invalid",
      "content-type": "application/json",
      cookie: rootCookie,
    },
    body: JSON.stringify({ email: "uncreated@example.invalid" }),
  });
  assert.equal(crossSite.status, 403);
  passed("cross-site invitation rejected");
  fixtureEmail = `p04-verification-${randomBytes(6).toString("hex")}@example.invalid`;
  const invitation = await request(
    "/admin/invite",
    { email: fixtureEmail },
    rootCookie,
  );
  assert.equal(
    invitation.status,
    201,
    "administrator creates an invited member",
  );
  const fixture = invitationResultSchema.parse(await invitation.json());
  const first = await request("/sign-in/email", {
    email: fixtureEmail,
    password: fixture.initialPassword,
  });
  assert.equal(first.status, 200);
  const firstCookie = cookie(first);
  const second = await request("/sign-in/email", {
    email: fixtureEmail,
    password: fixture.initialPassword,
  });
  const secondCookie = cookie(second);
  const memberAccount = await request("/get-session", undefined, firstCookie);
  assert.deepEqual(await memberAccount.json(), {
    user: { email: fixtureEmail, role: "member" },
    vault: "locked",
  });
  assert.equal(
    (
      await request(
        "/admin/invite",
        { email: "uncreated@example.invalid" },
        firstCookie,
      )
    ).status,
    403,
  );
  passed("remote D1 invitation, member login and privilege rejection");
  const newPassword = randomBytes(24).toString("base64url");
  assert.equal(
    (
      await request(
        "/change-password",
        { currentPassword: fixture.initialPassword, newPassword },
        firstCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await request("/sign-in/email", {
        email: fixtureEmail,
        password: fixture.initialPassword,
      })
    ).status,
    401,
  );
  assert.equal(
    await (await request("/get-session", undefined, secondCookie)).json(),
    null,
  );
  const updated = await request("/sign-in/email", {
    email: fixtureEmail,
    password: newPassword,
  });
  assert.equal(updated.status, 200);
  assert.equal(
    (await request("/revoke-sessions", {}, cookie(updated))).status,
    200,
  );
  passed("password change, old password rejection and device revocation");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(base);
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("登录密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByRole("heading", { name: "密码库已锁定" }).waitFor();
  assert.equal(await page.getByLabel("当前登录密码").count(), 0);
  await page.screenshot({
    path: `${directory}/vault-home.png`,
    fullPage: true,
  });
  await page.getByRole("link", { name: "账户安全" }).click();
  await page.getByLabel("当前登录密码").fill("fictional-current-password");
  await page
    .getByLabel("新登录密码", { exact: true })
    .fill("fictional-new-password");
  await page.getByLabel("确认新登录密码").fill("different-password");
  await page.getByRole("alert").waitFor();
  assert.equal(
    await page.getByLabel("确认新登录密码").getAttribute("aria-invalid"),
    "true",
  );
  assert.equal(
    await page.getByRole("button", { name: "更新登录密码" }).isDisabled(),
    true,
  );
  await page.screenshot({
    path: `${directory}/account-security.png`,
    fullPage: true,
  });
  await page.getByRole("link", { name: "用户管理" }).click();
  await page.getByRole("heading", { name: "邀请用户" }).waitFor();
  await page.screenshot({
    path: `${directory}/administrator.png`,
    fullPage: true,
  });
  await page.reload();
  await page.getByRole("heading", { name: "用户管理" }).waitFor();
  await page.getByRole("link", { name: "密码库", exact: true }).click();
  await page.getByRole("heading", { name: "密码库已锁定" }).waitFor();
  await page.getByRole("button", { name: "退出此设备" }).click();
  await page.getByRole("heading", { name: "登录 Keyora" }).waitFor();
  passed(
    "real browser shared landing, account security, inline mismatch and administrator navigation",
  );
  await page.getByLabel("邮箱", { exact: true }).fill(fixtureEmail);
  await page.getByLabel("登录密码", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByRole("heading", { name: "密码库已锁定" }).waitFor();
  assert.equal(await page.getByLabel("当前登录密码").count(), 0);
  assert.equal(await page.getByRole("link", { name: "用户管理" }).count(), 0);
  await page.getByRole("link", { name: "账户安全" }).click();
  await page.getByRole("heading", { name: "账户安全" }).waitFor();
  await page.getByRole("button", { name: "退出此设备" }).click();
  await page.getByRole("heading", { name: "登录 Keyora" }).waitFor();
  passed(
    "real member browser shares vault and security pages without administrator controls",
  );
  assert.equal((await request("/sign-out", {}, rootCookie)).status, 200);
  assert.equal(
    await (await request("/get-session", undefined, rootCookie)).json(),
    null,
  );
  passed("administrator verification session logout");
} catch {
  checks.push({ name: "remote verification", status: "failed" });
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (fixtureEmail) {
    try {
      proxy = await getPlatformProxy({
        configPath: "wrangler.p04.deploy.jsonc",
        remoteBindings: true,
        persist: false,
      });
      await proxy.env.KEYORA_DB.prepare(
        "UPDATE invites SET active=0 WHERE email=?",
      )
        .bind(fixtureEmail)
        .run();
      passed("verification fixture disabled without deleting accounts");
    } catch {
      checks.push({ name: "verification fixture cleanup", status: "failed" });
      process.exitCode = 1;
    }
  }
  await proxy?.dispose();
  const report = { base, checkedAt: new Date().toISOString(), checks };
  await writeFile(
    `${directory}/verification.json`,
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log(JSON.stringify(report));
}
