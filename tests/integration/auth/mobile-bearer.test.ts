import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, it } from "vitest";
import p03Migration from "../../../migrations/0001_p03.sql?raw";
import migration from "../../../migrations/0002_p04.sql?raw";
import passwordMigration from "../../../migrations/0003_p04_password.sql?raw";
import vaultMigration from "../../../migrations/0004_p05_vault.sql?raw";
import syncMigration from "../../../migrations/0005_p05_sync.sql?raw";
import deletionMigration from "../../../migrations/0006_p06_account_deletion.sql?raw";
import { createVaultSchema } from "../../../src/contracts/vault";
import { accountStatements } from "../../../src/worker/auth/provision";
import app from "../../../src/worker/index";
import fixtures from "../vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

const base = "https://keyora.test";
const email = "root@example.com";
const rootPassword = "fictional-root-password";
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  AUTH_SECRET: "fictional-auth-secret-for-local-tests-only-123456",
  AUTH_ORIGIN: base,
};
let seed: Awaited<ReturnType<typeof accountStatements>>;

function mobileAuthRequest(path: string, body?: unknown, token?: string) {
  return app.request(
    `${base}/api/v1/auth${path}`,
    {
      method: body !== undefined ? "POST" : "GET",
      headers: {
        "x-keyora-client": "mobile",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
    bindings,
  );
}

function webAuthRequest(path: string, body?: unknown, cookie?: string) {
  return app.request(
    `${base}/api/v1/auth${path}`,
    {
      method: body !== undefined ? "POST" : "GET",
      headers: {
        origin: base,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
    bindings,
  );
}

async function mobileLogin(password = rootPassword) {
  const response = await mobileAuthRequest("/sign-in/email", {
    email,
    password,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("set-auth-token")).toBeNull();
  const payload = await response.json<{ success: true; token?: string }>();
  expect(payload.success).toBe(true);
  expect(payload.token).toBeTruthy();
  return payload.token as string;
}

beforeAll(async () => {
  await import("../../../src/worker/auth/service");
  await import("../../../src/worker/vault/routes");
  for (const sql of [
    p03Migration,
    migration,
    passwordMigration,
    vaultMigration,
    syncMigration,
    deletionMigration,
  ]
    .join("\n")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean))
    await env.KEYORA_DB.prepare(sql).run();
  seed = await accountStatements({
    email,
    password: rootPassword,
    authority: { kind: "bootstrap" },
  });
});

beforeEach(async () => {
  for (const table of [
    "restore_chunks",
    "vault_key_envelopes",
    "vault_objects",
    "vaults",
    "generations",
    "mutation_receipts",
    "transaction_guards",
    "account_deletions",
    "auth_access",
    "auth_session",
    "auth_account",
    "auth_user",
    "auth_verification",
    "auth_limits",
    "invites",
  ]) {
    try {
      await env.KEYORA_DB.prepare(`DELETE FROM ${table}`).run();
    } catch {
      // ignore tables not present in subset
    }
  }
  await env.KEYORA_DB.batch(
    seed.map((statement) =>
      env.KEYORA_DB.prepare(statement.sql).bind(...statement.params),
    ),
  );
});

it("issues a signed bearer token for mobile sign-in without exposing tokens to web sign-in", async () => {
  const webResponse = await webAuthRequest("/sign-in/email", {
    email,
    password: rootPassword,
  });
  expect(webResponse.status).toBe(200);
  expect(webResponse.headers.get("set-auth-token")).toBeNull();
  expect(await webResponse.json()).toEqual({ success: true });

  const token = await mobileLogin();
  expect(token.includes(".")).toBe(true);

  const sessionResponse = await mobileAuthRequest(
    "/get-session",
    undefined,
    token,
  );
  expect(sessionResponse.status).toBe(200);
  expect(await sessionResponse.json()).toEqual({
    user: { email, role: "superadmin", emailVerified: false },
    vault: "locked",
  });

  const vaultResponse = await app.request(
    `${base}/api/v1/vault`,
    {
      method: "GET",
      headers: {
        "x-keyora-client": "mobile",
        authorization: `Bearer ${token}`,
      },
    },
    bindings,
  );
  expect(vaultResponse.status).toBe(200);
  expect(await vaultResponse.json()).toBeNull();

  // Mobile can create a vault with Bearer auth and Web sees the exact same vault via Cookie
  const creation = createVaultSchema.parse(fixtures.command);
  const createResponse = await app.request(
    `${base}/api/v1/vault`,
    {
      method: "POST",
      headers: {
        "x-keyora-client": "mobile",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(creation),
    },
    bindings,
  );
  expect(createResponse.status, await createResponse.clone().text()).toBe(201);

  const webCookie = webResponse.headers.get("set-cookie")?.split(";")[0] ?? "";
  const webVaultResponse = await app.request(
    `${base}/api/v1/vault`,
    {
      method: "GET",
      headers: { origin: base, cookie: webCookie },
    },
    bindings,
  );
  expect(webVaultResponse.status).toBe(200);
  const webVault = await webVaultResponse.json<{ vaultId: string }>();
  expect(webVault.vaultId).toBe(creation.vaultId);
});

it("revokes mobile bearer tokens when web or mobile revokes sessions and rejects forged tokens", async () => {
  const token = await mobileLogin();
  const webLogin = await webAuthRequest("/sign-in/email", {
    email,
    password: rootPassword,
  });
  const cookie = webLogin.headers.get("set-cookie")?.split(";")[0] ?? "";

  // Unsigned or tampered bearer tokens are rejected
  const rawPart = token.split(".")[0] ?? "";
  expect(
    await (await mobileAuthRequest("/get-session", undefined, rawPart)).json(),
  ).toBeNull();
  expect(
    await (
      await mobileAuthRequest("/get-session", undefined, `${token}tampered`)
    ).json(),
  ).toBeNull();

  // Revoking from web immediately revokes the mobile token
  expect((await webAuthRequest("/revoke-sessions", {}, cookie)).status).toBe(
    200,
  );
  expect(
    await (await mobileAuthRequest("/get-session", undefined, token)).json(),
  ).toBeNull();
  expect(
    (
      await app.request(
        `${base}/api/v1/vault`,
        {
          method: "GET",
          headers: { authorization: `Bearer ${token}` },
        },
        bindings,
      )
    ).status,
  ).toBe(401);
});

it("enforces origin and cookie CSRF guards even when mobile headers or bearer tokens are sent", async () => {
  const token = await mobileLogin();
  const webLogin = await webAuthRequest("/sign-in/email", {
    email,
    password: rootPassword,
  });
  const cookie = webLogin.headers.get("set-cookie")?.split(";")[0] ?? "";

  // Cross-site Origin is always rejected even with mobile client header or bearer
  expect(
    (
      await app.request(
        `${base}/api/v1/auth/sign-in/email`,
        {
          method: "POST",
          headers: {
            origin: "https://evil.test",
            "x-keyora-client": "mobile",
            "content-type": "application/json",
          },
          body: JSON.stringify({ email, password: rootPassword }),
        },
        bindings,
      )
    ).status,
  ).toBe(403);

  expect(
    (
      await app.request(
        `${base}/api/v1/auth/revoke-sessions`,
        {
          method: "POST",
          headers: {
            origin: "https://evil.test",
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: "{}",
        },
        bindings,
      )
    ).status,
  ).toBe(403);

  // Cookie without Origin is rejected even if Bearer is also attached
  expect(
    (
      await app.request(
        `${base}/api/v1/auth/revoke-sessions`,
        {
          method: "POST",
          headers: {
            cookie,
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: "{}",
        },
        bindings,
      )
    ).status,
  ).toBe(403);

  // Mobile sign-out works with Bearer and invalidates session
  expect((await mobileAuthRequest("/sign-out", {}, token)).status).toBe(200);
  expect(
    await (await mobileAuthRequest("/get-session", undefined, token)).json(),
  ).toBeNull();

  // Wrong password returns a clear credential message rather than a permissions error
  const wrongPassword = await mobileAuthRequest("/sign-in/email", {
    email,
    password: "wrong-password-123",
  });
  expect(wrongPassword.status).toBe(401);
  expect(await wrongPassword.json()).toEqual({
    error: {
      code: "AUTH_401",
      message: "邮箱或登录密码不正确，请检查后重试",
    },
  });
});
