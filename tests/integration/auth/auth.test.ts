import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import migration from "../../../migrations/0002_p04.sql?raw";
import { createAuth } from "../../../src/worker/auth/service";
import app from "../../../src/worker/index";

const base = "https://keyora.test";
const email = "invited@example.com";
let otp = "";
let mailFails = false;
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  AUTH_SECRET: "fictional-auth-secret-for-local-tests-only-123456",
  AUTH_ORIGIN: base,
  AUTH_FROM: "login@keyora.test",
  TURNSTILE_SECRET: "fictional",
  TURNSTILE_SITE_KEY: "fictional",
  EMAIL: {
    async send(message: { text: string }) {
      if (mailFails) throw new Error("provider detail must stay private");
      otp = message.text.match(/\d{6}/)?.[0] ?? "";
    },
  },
};
const headers = {
  origin: base,
  "content-type": "application/json",
  "x-turnstile-token": "test-token",
};
function request(path: string, body?: unknown, cookie?: string) {
  return app.request(
    `${base}/api/v1/auth${path}`,
    {
      method: body ? "POST" : "GET",
      headers: { ...headers, ...(cookie ? { cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    bindings,
  );
}
async function send() {
  return request("/email-otp/send-verification-otp", {
    email,
    type: "sign-in",
  });
}
async function login() {
  expect((await send()).status).toBe(200);
  expect(otp).toMatch(/^\d{6}$/);
  const response = await request("/sign-in/email-otp", { email, otp });
  expect(response.status, await response.clone().text()).toBe(200);
  return response;
}
beforeAll(async () => {
  for (const sql of migration
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await env.KEYORA_DB.prepare(sql).run();
});
beforeEach(async () => {
  otp = "";
  mailFails = false;
  for (const table of [
    "auth_session",
    "auth_account",
    "auth_user",
    "auth_verification",
    "auth_limits",
    "invites",
  ])
    await env.KEYORA_DB.prepare(`DELETE FROM ${table}`).run();
  await env.KEYORA_DB.prepare("INSERT INTO invites(email) VALUES (?)")
    .bind(email)
    .run();
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ success: true, hostname: "keyora.test", action: "login" }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});
it("logs in through Better Auth and D1, keeps the vault locked and revokes every device", async () => {
  const first = await login();
  expect(await first.clone().json()).toEqual({ success: true });
  const cookie = first.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(first.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  expect(first.headers.get("set-cookie")).toMatch(/Secure/);
  expect(first.headers.get("set-cookie")).toMatch(/SameSite=Strict/i);
  expect(
    await (await request("/get-session", undefined, cookie)).json(),
  ).toEqual({ user: { email }, vault: "locked" });
  await env.KEYORA_DB.prepare("DELETE FROM auth_limits").run();
  const second = await login();
  const other = second.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect((await request("/revoke-sessions", {}, cookie)).status).toBe(200);
  expect(
    await (await request("/get-session", undefined, other)).json(),
  ).toBeNull();
  expect((await request("/revoke-sessions", {}, other)).status).toBe(401);
});
it("stores protected OTPs and consumes a code at most once under concurrent login", async () => {
  expect((await send()).status).toBe(200);
  const row = await env.KEYORA_DB.prepare(
    "SELECT value FROM auth_verification",
  ).first<{ value: string }>();
  expect(row?.value).not.toContain(otp);
  const responses = await Promise.all([
    request("/sign-in/email-otp", { email, otp }),
    request("/sign-in/email-otp", { email, otp }),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
  expect((await request("/sign-in/email-otp", { email, otp })).status).toBe(
    400,
  );
});
it("rejects wrong, expired and exhausted OTPs", async () => {
  await send();
  const wrong = otp === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++)
    expect(
      (await request("/sign-in/email-otp", { email, otp: wrong })).status,
    ).toBe(400);
  expect((await request("/sign-in/email-otp", { email, otp })).status).toBe(
    400,
  );
  await env.KEYORA_DB.prepare("DELETE FROM auth_limits").run();
  await send();
  await env.KEYORA_DB.prepare(
    "UPDATE auth_verification SET expiresAt = 0",
  ).run();
  expect((await request("/sign-in/email-otp", { email, otp })).status).toBe(
    400,
  );
});
it("enforces invitations at HTTP and library registration boundaries", async () => {
  expect(
    (
      await request("/email-otp/send-verification-otp", {
        email: "outsider@example.com",
        type: "sign-in",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request("/sign-in/email-otp", {
        email: "outsider@example.com",
        otp: "123456",
      })
    ).status,
  ).toBe(403);
  expect(
    (await request("/sign-up/email", { email, password: "any-password" }))
      .status,
  ).toBe(404);
  const auth = createAuth(bindings);
  await expect(
    auth.api.sendVerificationOTP({
      body: { email: "outsider@example.com", type: "sign-in" },
    }),
  ).rejects.toThrow();
  expect(otp).toBe("");
  expect(
    await env.KEYORA_DB.prepare("SELECT id FROM auth_user").first(),
  ).toBeNull();
});
it("rejects revoked invitation on an existing session", async () => {
  const response = await login();
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  await env.KEYORA_DB.prepare("UPDATE invites SET active = 0").run();
  expect(
    await (await request("/get-session", undefined, cookie)).json(),
  ).toBeNull();
});
it("rejects cross-site and invalid Turnstile requests and throttles resends", async () => {
  const response = await app.request(
    `${base}/api/v1/auth/email-otp/send-verification-otp`,
    {
      method: "POST",
      headers: { ...headers, origin: "https://evil.test" },
      body: JSON.stringify({ email, type: "sign-in" }),
    },
    bindings,
  );
  expect(response.status).toBe(403);
  vi.mocked(fetch).mockImplementation(async () =>
    Response.json({ success: false }),
  );
  expect((await send()).status).toBe(403);
  expect(otp).toBe("");
  expect((await send()).status).toBe(429);
});
it("returns a redacted mail failure without issuing a session", async () => {
  mailFails = true;
  const response = await send();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("provider detail");
  expect(
    await env.KEYORA_DB.prepare("SELECT id FROM auth_verification").first(),
  ).toBeNull();
  expect(
    await env.KEYORA_DB.prepare("SELECT id FROM auth_session").first(),
  ).toBeNull();
});
