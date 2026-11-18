import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import migration from "../../../migrations/0002_p04.sql?raw";
import passwordMigration from "../../../migrations/0003_p04_password.sql?raw";
import deletionMigration from "../../../migrations/0006_p06_account_deletion.sql?raw";
import {
  accountStatements,
  provisionAccount,
} from "../../../src/worker/auth/provision";
import app from "../../../src/worker/index";

const base = "https://keyora.test";
const email = "root@example.com";
const rootPassword = "fictional-root-password";
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  AUTH_SECRET: "fictional-auth-secret-for-local-tests-only-123456",
  AUTH_ORIGIN: base,
};
let seed: Awaited<ReturnType<typeof accountStatements>>;
function request(path: string, body?: unknown, cookie?: string) {
  return app.request(
    `${base}/api/v1/auth${path}`,
    {
      method: body ? "POST" : "GET",
      headers: {
        origin: base,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    bindings,
  );
}
async function login(address = email, password = rootPassword) {
  const response = await request("/sign-in/email", {
    email: address,
    password,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return response.headers.get("set-cookie")?.split(";")[0] ?? "";
}
beforeAll(async () => {
  await import("../../../src/worker/auth/service");
  for (const sql of `${migration}\n${passwordMigration}
${deletionMigration}`
    .split(";")
    .map((s) => s.trim())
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
    "auth_access",
    "auth_session",
    "auth_account",
    "auth_user",
    "auth_verification",
    "auth_limits",
    "invites",
  ])
    await env.KEYORA_DB.prepare(`DELETE FROM ${table}`).run();
  await env.KEYORA_DB.batch(
    seed.map((statement) =>
      env.KEYORA_DB.prepare(statement.sql).bind(...statement.params),
    ),
  );
});
afterEach(() => vi.restoreAllMocks());
it("logs in without email services, exposes no token and keeps the vault locked", async () => {
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("No external services"));
  const response = await request("/sign-in/email", {
    email: email.toUpperCase(),
    password: rootPassword,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true });
  expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  expect(response.headers.get("set-cookie")).toMatch(/Secure/);
  expect(response.headers.get("set-cookie")).toMatch(/SameSite=Strict/i);
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(
    await (await request("/get-session", undefined, cookie)).json(),
  ).toEqual({ user: { email, role: "superadmin" }, vault: "locked" });
  expect(network).not.toHaveBeenCalled();
});
it("lets the superadmin provision a member who can log in, but cannot invite or elevate privileges", async () => {
  const root = await login();
  const response = await request(
    "/admin/invite",
    { email: " Member@Example.com " },
    root,
  );
  expect(response.status).toBe(201);
  const created = await response.json<{
    email: string;
    initialPassword: string;
  }>();
  expect(created.email).toBe("member@example.com");
  expect(created.initialPassword.length).toBeGreaterThanOrEqual(24);
  const hash = await env.KEYORA_DB.prepare(
    "SELECT password FROM auth_account WHERE userId=(SELECT id FROM auth_user WHERE email=?)",
  )
    .bind(created.email)
    .first<{ password: string }>();
  expect(hash?.password).not.toBe(created.initialPassword);
  const member = await login(created.email, created.initialPassword);
  expect(
    await (await request("/get-session", undefined, member)).json(),
  ).toEqual({
    user: { email: created.email, role: "member" },
    vault: "locked",
  });
  expect(
    (await request("/admin/invite", { email: "other@example.com" }, member))
      .status,
  ).toBe(403);
  expect(
    (
      await request(
        "/admin/invite",
        { email: "other@example.com", role: "superadmin" },
        root,
      )
    ).status,
  ).toBe(400);
  expect(
    (await request("/admin/invite", { email: "other@example.com" })).status,
  ).toBe(401);
});
it("changes only the caller password, rejects the old password and revokes other devices", async () => {
  const first = await login();
  const other = await login();
  expect(
    (
      await request(
        "/change-password",
        { currentPassword: "wrong", newPassword: "fictional-new-password" },
        first,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await request(
        "/change-password",
        { currentPassword: rootPassword, newPassword: "short" },
        first,
      )
    ).status,
  ).toBe(400);
  const changed = await request(
    "/change-password",
    { currentPassword: rootPassword, newPassword: "fictional-new-password" },
    first,
  );
  expect(changed.status).toBe(200);
  expect(await changed.json()).toEqual({ success: true });
  expect(
    (await request("/sign-in/email", { email, password: rootPassword })).status,
  ).toBe(401);
  await login(email, "fictional-new-password");
  expect(
    await (await request("/get-session", undefined, other)).json(),
  ).toBeNull();
});
it("rejects public registration, OTP and uninvited or incorrect credentials", async () => {
  for (const path of [
    "/sign-up/email",
    "/email-otp/send-verification-otp",
    "/sign-in/email-otp",
    "/reset-password",
  ])
    expect(
      (
        await request(path, {
          email: "outsider@example.com",
          password: "fictional-password",
        })
      ).status,
    ).toBe(404);
  expect(
    (
      await request("/sign-in/email", {
        email: "outsider@example.com",
        password: "fictional-password",
      })
    ).status,
  ).toBe(401);
  expect(
    (await request("/sign-in/email", { email, password: "wrong" })).status,
  ).toBe(401);
  expect(
    await env.KEYORA_DB.prepare(
      "SELECT id FROM auth_user WHERE email='outsider@example.com'",
    ).first(),
  ).toBeNull();
});
it("rejects a disabled invitation and immediately invalidates its existing session", async () => {
  const cookie = await login();
  await env.KEYORA_DB.prepare("UPDATE invites SET active=0").run();
  expect(
    await (await request("/get-session", undefined, cookie)).json(),
  ).toBeNull();
  expect(
    (await request("/admin/invite", { email: "other@example.com" }, cookie))
      .status,
  ).toBe(401);
  expect(
    (await request("/sign-in/email", { email, password: rootPassword })).status,
  ).not.toBe(200);
});
it("rejects cross-site requests and throttles password guesses", async () => {
  const response = await app.request(
    `${base}/api/v1/auth/sign-in/email`,
    {
      method: "POST",
      headers: {
        origin: "https://evil.test",
        "content-type": "application/json",
      },
      body: JSON.stringify({ email, password: rootPassword }),
    },
    bindings,
  );
  expect(response.status).toBe(403);
  for (let i = 0; i < 10; i++)
    expect(
      (await request("/sign-in/email", { email, password: "wrong" })).status,
    ).toBe(401);
  expect(
    (await request("/sign-in/email", { email, password: rootPassword })).status,
  ).toBe(429);
});
it("revokes every existing session and rejects subsequent protected requests", async () => {
  const first = await login();
  const second = await login();
  expect((await request("/revoke-sessions", {}, first)).status).toBe(200);
  expect(
    await (await request("/get-session", undefined, second)).json(),
  ).toBeNull();
  expect(
    (await request("/admin/invite", { email: "other@example.com" }, second))
      .status,
  ).toBe(401);
});
it("does not overwrite an existing user's password during a duplicate invitation", async () => {
  const root = await login();
  const first = await request(
    "/admin/invite",
    { email: "member@example.com" },
    root,
  );
  const created = await first.json<{ initialPassword: string }>();
  expect(
    (await request("/admin/invite", { email: "member@example.com" }, root))
      .status,
  ).toBe(409);
  await login("member@example.com", created.initialPassword);
});
it("rolls back every provisioning row when the last write fails", async () => {
  const root = await login();
  await env.KEYORA_DB.exec(
    "CREATE TRIGGER fail_access BEFORE INSERT ON auth_access BEGIN SELECT RAISE(ABORT,'injected'); END;",
  );
  try {
    expect(
      (await request("/admin/invite", { email: "rollback@example.com" }, root))
        .status,
    ).toBe(503);
    expect(
      await env.KEYORA_DB.prepare(
        "SELECT id FROM auth_user WHERE email='rollback@example.com'",
      ).first(),
    ).toBeNull();
    expect(
      await env.KEYORA_DB.prepare(
        "SELECT email FROM invites WHERE email='rollback@example.com'",
      ).first(),
    ).toBeNull();
  } finally {
    await env.KEYORA_DB.exec("DROP TRIGGER fail_access");
  }
});
it("cannot bootstrap a second administrator or provision after the authorizing session is revoked", async () => {
  await expect(
    provisionAccount(env.KEYORA_DB, {
      email: "another@example.com",
      password: "fictional-password",
      authority: { kind: "bootstrap" },
    }),
  ).rejects.toThrow();
  await expect(
    provisionAccount(env.KEYORA_DB, {
      email: "another@example.com",
      password: "fictional-password",
      authority: { kind: "session", userId: "missing", sessionId: "missing" },
    }),
  ).rejects.toThrow();
  expect(
    await env.KEYORA_DB.prepare(
      "SELECT id FROM auth_user WHERE email='another@example.com'",
    ).first(),
  ).toBeNull();
});
