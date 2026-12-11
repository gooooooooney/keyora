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
import { captureOutgoingEmails } from "../helpers/email-otp";

const base = "https://keyora.test";
const email = "root@example.com";
const rootPassword = "fictional-root-password";
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  AUTH_SECRET: "fictional-auth-secret-for-local-tests-only-123456",
  AUTH_ORIGIN: base,
};
/** 配置了邮件服务的绑定，用于 OTP / 邀请邮件相关用例。 */
const emailBindings = {
  ...bindings,
  RESEND_API_KEY: "fictional-resend-api-key-for-integration-tests",
};
let seed: Awaited<ReturnType<typeof accountStatements>>;
function request(
  path: string,
  body?: unknown,
  cookie?: string,
  env = bindings,
) {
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
    env,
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
/** 通过邮箱验证码完成受邀账户登录，返回会话 Cookie。 */
async function signInWithOtp(
  address: string,
  outbox?: ReturnType<typeof captureOutgoingEmails>,
) {
  const capture = outbox ?? captureOutgoingEmails();
  try {
    const send = await request(
      "/email-otp/send-verification-otp",
      { email: address, type: "sign-in" },
      undefined,
      emailBindings,
    );
    expect(send.status, await send.clone().text()).toBe(200);
    expect(await send.json()).toEqual({ success: true });
    const otp = await capture.otpForEventually(address);
    const signIn = await request(
      "/sign-in/email-otp",
      { email: address, otp },
      undefined,
      emailBindings,
    );
    expect(signIn.status, await signIn.clone().text()).toBe(200);
    return signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
  } finally {
    if (!outbox) capture.restore();
  }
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
  ).toEqual({
    user: { email, role: "superadmin", emailVerified: false },
    vault: "locked",
  });
  expect(network).not.toHaveBeenCalled();
});
it("lets the superadmin provision a member who signs in with an email code, but cannot invite or elevate privileges", async () => {
  const root = await login();
  const response = await request(
    "/admin/invite",
    { email: " Member@Example.com " },
    root,
  );
  expect(response.status).toBe(201);
  const created = await response.json<{
    email: string;
    emailSent: boolean;
    emailError?: string;
  }>();
  // 未配置 RESEND_API_KEY 时账户创建成功但邀请邮件失败，不返回 initialPassword。
  expect(created).toEqual({
    email: "member@example.com",
    emailSent: false,
    emailError: "邮件服务暂未配置",
  });
  const hash = await env.KEYORA_DB.prepare(
    "SELECT password FROM auth_account WHERE userId=(SELECT id FROM auth_user WHERE email=?)",
  )
    .bind(created.email)
    .first<{ password: string }>();
  expect(hash?.password).toBeTruthy();
  expect(hash?.password).not.toBe("member@example.com");
  const member = await signInWithOtp(created.email);
  expect(
    await (await request("/get-session", undefined, member)).json(),
  ).toEqual({
    user: { email: created.email, role: "member", emailVerified: true },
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
it("rejects public registration, keeps unknown emails private and rejects uninvited or incorrect credentials", async () => {
  for (const path of ["/sign-up/email", "/reset-password"])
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
it("keeps OTP emails private for uninvited mailboxes and requires a configured email service", async () => {
  // 未配置邮件服务：同步 OTP 发送直接 503。
  expect(
    (
      await request("/email-otp/send-verification-otp", {
        email,
        type: "sign-in",
      })
    ).status,
  ).toBe(503);
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("No external services"));
  // 未受邀 / 已停用 / 已注销的邮箱：不发邮件、不创建账户，统一返回成功（防枚举）。
  const stealth = await request(
    "/email-otp/send-verification-otp",
    { email: "outsider@example.com", type: "sign-in" },
    undefined,
    emailBindings,
  );
  expect(stealth.status).toBe(200);
  expect(await stealth.json()).toEqual({ success: true });
  const stealthReset = await request(
    "/email-otp/send-verification-otp",
    { email: "outsider@example.com", type: "forget-password" },
    undefined,
    emailBindings,
  );
  expect(stealthReset.status).toBe(200);
  expect(await stealthReset.json()).toEqual({ success: true });
  // 验证码登录同样拒绝未受邀邮箱。
  expect(
    (
      await request(
        "/sign-in/email-otp",
        { email: "outsider@example.com", otp: "123456" },
        undefined,
        emailBindings,
      )
    ).status,
  ).toBe(400);
  expect(
    await env.KEYORA_DB.prepare(
      "SELECT id FROM auth_user WHERE email='outsider@example.com'",
    ).first(),
  ).toBeNull();
  expect(
    await env.KEYORA_DB.prepare(
      "SELECT identifier FROM auth_verification WHERE identifier LIKE '%outsider@example.com%'",
    ).first(),
  ).toBeNull();
  expect(network).not.toHaveBeenCalled();
});
it("resets login password with an email code, revokes sessions and notifies the member", async () => {
  const root = await login();
  const outbox = captureOutgoingEmails();
  try {
    const memberEmail = "reset-flow@example.com";
    expect(
      (await request("/admin/invite", { email: memberEmail }, root)).status,
    ).toBe(201);
    const memberCookie = await signInWithOtp(memberEmail, outbox);
    expect(
      await (await request("/get-session", undefined, memberCookie)).json(),
    ).toEqual({
      user: { email: memberEmail, role: "member", emailVerified: true },
      vault: "locked",
    });
    // 发送 forget-password 验证码
    const send = await request(
      "/email-otp/send-verification-otp",
      { email: memberEmail, type: "forget-password" },
      undefined,
      emailBindings,
    );
    expect(send.status).toBe(200);
    const otp = await outbox.otpForEventually(memberEmail);
    // 新密码不足 12 位直接拒绝
    expect(
      (
        await request(
          "/email-otp/reset-password",
          { email: memberEmail, otp, newPassword: "only-8-char" },
          undefined,
          emailBindings,
        )
      ).status,
    ).toBe(400);
    const reset = await request(
      "/email-otp/reset-password",
      {
        email: memberEmail,
        otp,
        newPassword: "fictional-reset-new-password",
      },
      undefined,
      emailBindings,
    );
    expect(reset.status, await reset.clone().text()).toBe(200);
    expect(await reset.json()).toEqual({ success: true });
    // 重置后撤销该用户全部历史会话
    expect(
      await (await request("/get-session", undefined, memberCookie)).json(),
    ).toBeNull();
    // 新登录密码生效
    await login(memberEmail, "fictional-reset-new-password");
    // 异步发出 password_reset 安全提醒
    await vi.waitFor(() => {
      const alert = outbox.emails.find(
        (message) =>
          message.to === memberEmail && message.subject?.includes("已重置"),
      );
      expect(alert).toBeTruthy();
    });
  } finally {
    outbox.restore();
  }
});
it("verifies the signed-in account email and throttles per-mailbox OTP requests", async () => {
  const root = await login();
  const outbox = captureOutgoingEmails();
  try {
    expect(
      await (await request("/get-session", undefined, root)).json(),
    ).toEqual({
      user: { email, role: "superadmin", emailVerified: false },
      vault: "locked",
    });
    const send = await request(
      "/email-otp/send-verification-otp",
      { email, type: "email-verification" },
      root,
      emailBindings,
    );
    expect(send.status).toBe(200);
    const otp = await outbox.otpForEventually(email);
    const verified = await request(
      "/email-otp/verify-email",
      { otp },
      root,
      emailBindings,
    );
    expect(verified.status, await verified.clone().text()).toBe(200);
    expect(
      await (await request("/get-session", undefined, root)).json(),
    ).toEqual({
      user: { email, role: "superadmin", emailVerified: true },
      vault: "locked",
    });
    // 同邮箱同类型 60 秒冷却：第二次发送 429
    const second = await request(
      "/email-otp/send-verification-otp",
      { email, type: "email-verification" },
      root,
      emailBindings,
    );
    expect(second.status).toBe(429);
  } finally {
    outbox.restore();
  }
});
it("resends invitation emails for active invited accounts only", async () => {
  const root = await login();
  const outbox = captureOutgoingEmails();
  try {
    const memberEmail = "resend-flow@example.com";
    const invited = await request(
      "/admin/invite",
      { email: memberEmail },
      root,
    );
    expect(invited.status).toBe(201);
    const invitedBody = await invited.json<{
      email: string;
      emailSent: boolean;
      emailError?: string;
    }>();
    expect(invitedBody.emailSent).toBe(false);
    expect(invitedBody.emailError).toBe("邮件服务暂未配置");
    // member 无权重发
    const memberCookie = await signInWithOtp(memberEmail, outbox);
    expect(
      (
        await request(
          "/admin/invite/resend",
          { email: memberEmail },
          memberCookie,
        )
      ).status,
    ).toBe(403);
    // superadmin 重发成功（配置邮件服务）
    const resent = await request(
      "/admin/invite/resend",
      { email: memberEmail },
      root,
      emailBindings,
    );
    expect(resent.status, await resent.clone().text()).toBe(200);
    expect(await resent.json()).toEqual({
      email: memberEmail,
      emailSent: true,
    });
    // 60 秒内同邮箱只能重发一次
    expect(
      (
        await request(
          "/admin/invite/resend",
          { email: memberEmail },
          root,
          emailBindings,
        )
      ).status,
    ).toBe(429);
    // 未受邀邮箱返回 404
    expect(
      (
        await request(
          "/admin/invite/resend",
          { email: "never-invited@example.com" },
          root,
          emailBindings,
        )
      ).status,
    ).toBe(404);
  } finally {
    outbox.restore();
  }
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
  expect(first.status).toBe(201);
  const before = await env.KEYORA_DB.prepare(
    "SELECT password FROM auth_account WHERE userId=(SELECT id FROM auth_user WHERE email='member@example.com')",
  ).first<{ password: string }>();
  expect(before?.password).toBeTruthy();
  expect(
    (await request("/admin/invite", { email: "member@example.com" }, root))
      .status,
  ).toBe(409);
  const after = await env.KEYORA_DB.prepare(
    "SELECT password FROM auth_account WHERE userId=(SELECT id FROM auth_user WHERE email='member@example.com')",
  ).first<{ password: string }>();
  expect(after?.password).toBe(before?.password);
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
