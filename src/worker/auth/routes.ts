import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  inviteSchema,
  loginSchema,
  passwordChangeSchema,
  resendInviteSchema,
  resetPasswordOtpSchema,
  sendOtpSchema,
  signInOtpSchema,
  verifyEmailOtpSchema,
} from "../../contracts/auth";
import {
  backgroundContext,
  EmailDeliveryError,
  scheduleBackground,
  sendInvitationEmail,
  sendSecurityAlertEmail,
} from "../email/service";
import { permit } from "./limits";
import {
  isAllowedMutationRequest,
  isMobileClientRequest,
  MOBILE_PUBLIC_AUTH_PATHS,
} from "./request-guard";
import type { AuthEnvironment } from "./service";
import { readAccountIdentity } from "./session";

const endpoints = new Map([
  ["/sign-in/email", "POST"],
  ["/email-otp/send-verification-otp", "POST"],
  ["/sign-in/email-otp", "POST"],
  ["/email-otp/reset-password", "POST"],
  ["/email-otp/verify-email", "POST"],
  ["/get-session", "GET"],
  ["/sign-out", "POST"],
  ["/revoke-sessions", "POST"],
  ["/change-password", "POST"],
  ["/admin/invite", "POST"],
  ["/admin/invite/resend", "POST"],
]);
export const authRoutes = new Hono<{ Bindings: AuthEnvironment }>();
authRoutes.use(
  "*",
  bodyLimit({
    maxSize: 2048,
    onError: (c) =>
      c.json({ error: { code: "AUTH_413", message: "请求内容过大" } }, 413),
  }),
);

/** 有效受邀账户：存在于 auth_user、invites.active=1 且未申请注销。 */
async function activeAccountRow(db: D1Database, email: string) {
  return db
    .prepare(
      "SELECT u.id FROM auth_user u JOIN invites i ON i.email = u.email LEFT JOIN account_deletions d ON d.account_id = u.id WHERE u.email = ? AND i.active = 1 AND d.account_id IS NULL",
    )
    .bind(email)
    .first<{ id: string }>();
}

authRoutes.all("/api/v1/auth/*", async (c) => {
  const path = new URL(c.req.url).pathname.slice("/api/v1/auth".length);
  const fail = (
    status: 400 | 401 | 403 | 404 | 409 | 429 | 503,
    customMessage?: string,
  ) =>
    c.json(
      {
        error: {
          code: `AUTH_${status}`,
          message:
            customMessage ??
            (status === 429
              ? "操作过于频繁，请稍后重试"
              : status === 409
                ? "该邮箱已有账户，请勿重复邀请"
                : status === 503
                  ? "登录服务暂不可用，请稍后重试"
                  : "请求未完成，请检查登录信息或权限"),
        },
      },
      status,
    );
  const emailUnavailable = () =>
    c.json(
      {
        error: {
          code: "AUTH_503",
          message: "邮件服务暂未配置，请联系管理员",
        },
      },
      503,
    );
  if (endpoints.get(path) !== c.req.method) return fail(404);
  if (
    !c.env.KEYORA_DB ||
    !c.env.AUTH_SECRET ||
    c.env.AUTH_SECRET.length < 32 ||
    !c.env.AUTH_ORIGIN
  )
    return fail(503);
  if (new URL(c.req.url).origin !== c.env.AUTH_ORIGIN) return fail(403);
  if (
    c.req.method === "POST" &&
    !isAllowedMutationRequest({
      headers: c.req.raw.headers,
      authOrigin: c.env.AUTH_ORIGIN,
      allowMobileSignIn: MOBILE_PUBLIC_AUTH_PATHS.has(path),
    })
  )
    return fail(403);
  const mobileClient = isMobileClientRequest(c.req.raw.headers);
  try {
    let body: unknown = {};
    if (c.req.method === "POST") {
      try {
        body = await c.req.json();
      } catch {
        return fail(400);
      }
    }
    const source = c.req.header("cf-connecting-ip") ?? "local";
    if (
      c.req.method === "POST" &&
      !(await permit(c.env.KEYORA_DB, `ip:${source}:${path}`, 30, 600))
    )
      return fail(429);
    const { createAuth } = await import("./service");
    const auth = createAuth(c.env);
    async function forward(data: object, invalidMessage?: string) {
      const headers = new Headers(c.req.raw.headers);
      headers.delete("content-length");
      const response = await auth.handler(
        new Request(c.req.url, {
          method: "POST",
          headers,
          body: JSON.stringify(data),
        }),
      );
      if (!response.ok)
        return fail(
          response.status === 401 ? 401 : 400,
          response.status === 401 ? undefined : invalidMessage,
        );
      const outputHeaders = new Headers(response.headers);
      const authToken = outputHeaders.get("set-auth-token");
      outputHeaders.delete("content-length");
      outputHeaders.delete("set-auth-token");
      outputHeaders.delete("access-control-expose-headers");
      if (mobileClient) {
        outputHeaders.delete("set-cookie");
        return new Response(
          JSON.stringify(
            authToken ? { success: true, token: authToken } : { success: true },
          ),
          { headers: outputHeaders },
        );
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: outputHeaders,
      });
    }
    function notifySecurity(
      event: Parameters<typeof sendSecurityAlertEmail>[1]["event"],
      recipient: string,
    ) {
      scheduleBackground(backgroundContext(c), () =>
        sendSecurityAlertEmail(c.env, {
          to: recipient,
          event,
          occurredAt: new Date(),
          clientKind: mobileClient ? "mobile" : "web",
          appOrigin: c.env.AUTH_ORIGIN,
        }),
      );
    }
    if (path === "/sign-in/email") {
      const parsed = loginSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      if (
        !(await permit(c.env.KEYORA_DB, `login:${parsed.data.email}`, 10, 300))
      )
        return fail(429);
      return forward(parsed.data);
    }
    if (path === "/email-otp/send-verification-otp") {
      const parsed = sendOtpSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      if (!c.env.RESEND_API_KEY?.trim()) return emailUnavailable();
      if (!(await permit(c.env.KEYORA_DB, `otp-ip:${source}`, 20, 600)))
        return fail(429);
      let verifiedAccountEmail = false;
      if (parsed.data.type === "email-verification") {
        const account = await readAccountIdentity({
          auth,
          db: c.env.KEYORA_DB,
          headers: c.req.raw.headers,
        });
        if (!account) return fail(401);
        if (parsed.data.email !== account.email) return fail(403);
        verifiedAccountEmail = account.emailVerified;
      }
      // 先执行单邮箱限频再校验账户是否存在，避免通过 200/429 差异探测已注册邮箱。
      if (
        !(await permit(
          c.env.KEYORA_DB,
          `otp-cooldown:${parsed.data.type}:${parsed.data.email}`,
          1,
          60,
        ))
      )
        return fail(429, "发送过于频繁，请 60 秒后再试");
      if (
        !(await permit(
          c.env.KEYORA_DB,
          `otp-hour:${parsed.data.email}`,
          8,
          3600,
        ))
      )
        return fail(429, "验证码请求次数已达上限，请稍后再试");
      if (verifiedAccountEmail) return c.json({ success: true });
      if (
        parsed.data.type !== "email-verification" &&
        !(await activeAccountRow(c.env.KEYORA_DB, parsed.data.email))
      )
        return c.json({ success: true });
      return forward(parsed.data);
    }
    if (path === "/sign-in/email-otp") {
      const parsed = signInOtpSchema.safeParse(body);
      if (!parsed.success) return fail(400, "请输入有效的邮箱和 6 位验证码");
      if (
        !(await permit(c.env.KEYORA_DB, `login:${parsed.data.email}`, 10, 300))
      )
        return fail(429);
      if (!(await activeAccountRow(c.env.KEYORA_DB, parsed.data.email)))
        return fail(400, "验证码无效或已过期，请重新获取");
      return forward(parsed.data, "验证码无效或已过期，请重新获取");
    }
    if (path === "/email-otp/reset-password") {
      const parsed = resetPasswordOtpSchema.safeParse(body);
      if (!parsed.success)
        return fail(400, "请检查邮箱、6 位验证码及新密码（至少 12 位）");
      if (
        !(await permit(c.env.KEYORA_DB, `reset:${parsed.data.email}`, 10, 300))
      )
        return fail(429);
      const target = await activeAccountRow(c.env.KEYORA_DB, parsed.data.email);
      if (!target) return fail(400, "验证码无效或已过期，请重新获取");
      const response = await forward(
        {
          email: parsed.data.email,
          otp: parsed.data.otp,
          password: parsed.data.newPassword,
        },
        "验证码无效或已过期，请重新获取",
      );
      if (response.ok) {
        await c.env.KEYORA_DB.prepare("DELETE FROM auth_session WHERE userId=?")
          .bind(target.id)
          .run();
        scheduleBackground(backgroundContext(c), () =>
          sendSecurityAlertEmail(c.env, {
            to: parsed.data.email,
            event: "password_reset",
            occurredAt: new Date(),
            clientKind: mobileClient ? "mobile" : "web",
            appOrigin: c.env.AUTH_ORIGIN,
          }),
        );
      }
      return response;
    }
    const account = await readAccountIdentity({
      auth,
      db: c.env.KEYORA_DB,
      headers: c.req.raw.headers,
    });
    if (!account) return path === "/get-session" ? c.json(null) : fail(401);
    if (path === "/get-session")
      return c.json({
        user: {
          email: account.email,
          role: account.role,
          emailVerified: account.emailVerified,
        },
        vault: "locked",
      });
    if (path === "/change-password") {
      const parsed = passwordChangeSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      const response = await forward({
        ...parsed.data,
        revokeOtherSessions: true,
      });
      if (response.ok) notifySecurity("password_changed", account.email);
      return response;
    }
    if (path === "/revoke-sessions") {
      const response = await forward({});
      if (response.ok) notifySecurity("sessions_revoked", account.email);
      return response;
    }
    if (path === "/email-otp/verify-email") {
      const parsed = verifyEmailOtpSchema.safeParse(body);
      if (!parsed.success) return fail(400, "请输入 6 位数字验证码");
      return forward(
        { email: account.email, otp: parsed.data.otp },
        "验证码无效或已过期，请重新获取",
      );
    }
    if (path === "/admin/invite") {
      if (account.role !== "superadmin") return fail(403);
      const parsed = inviteSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      if (
        !(await permit(
          c.env.KEYORA_DB,
          `invite:${account.accountId}`,
          30,
          3600,
        ))
      )
        return fail(429);
      const { provisionAccount, generateInitialPassword } = await import(
        "./provision"
      );
      // 随机内部密码仅用于生成哈希占位，永远不会返回给调用方。
      const internalPassword = generateInitialPassword();
      try {
        await provisionAccount(c.env.KEYORA_DB, {
          email: parsed.data.email,
          password: internalPassword,
          authority: {
            kind: "session",
            userId: account.accountId,
            sessionId: account.sessionId,
          },
        });
      } catch {
        if (
          await c.env.KEYORA_DB.prepare(
            "SELECT id FROM auth_user WHERE email=?",
          )
            .bind(parsed.data.email)
            .first()
        )
          return fail(409);
        return fail(503);
      }
      const invitation = await sendInvitationEmail(c.env, {
        to: parsed.data.email,
        appOrigin: c.env.AUTH_ORIGIN,
        inviterEmail: account.email,
      });
      return invitation.ok
        ? c.json({ email: parsed.data.email, emailSent: true }, 201)
        : c.json(
            {
              email: parsed.data.email,
              emailSent: false,
              emailError: invitation.error,
            },
            201,
          );
    }
    if (path === "/admin/invite/resend") {
      if (account.role !== "superadmin") return fail(403);
      const parsed = resendInviteSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      if (
        !(await permit(
          c.env.KEYORA_DB,
          `invite-resend:${account.accountId}`,
          30,
          3600,
        ))
      )
        return fail(429);
      if (
        !(await permit(
          c.env.KEYORA_DB,
          `invite-resend:${parsed.data.email}`,
          1,
          60,
        ))
      )
        return fail(429);
      if (!(await activeAccountRow(c.env.KEYORA_DB, parsed.data.email)))
        return fail(404);
      const invitation = await sendInvitationEmail(c.env, {
        to: parsed.data.email,
        appOrigin: c.env.AUTH_ORIGIN,
        inviterEmail: account.email,
        idempotencyEvent: `invitation-resend/${Date.now()}`,
      });
      return invitation.ok
        ? c.json({ email: parsed.data.email, emailSent: true })
        : c.json({
            email: parsed.data.email,
            emailSent: false,
            emailError: invitation.error,
          });
    }
    return forward({});
  } catch (error) {
    if (error instanceof EmailDeliveryError) return fail(503, error.message);
    return fail(503);
  }
});
