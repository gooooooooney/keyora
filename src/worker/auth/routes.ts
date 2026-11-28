import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  inviteSchema,
  loginSchema,
  passwordChangeSchema,
} from "../../contracts/auth";
import { permit } from "./limits";
import {
  isAllowedMutationRequest,
  isMobileClientRequest,
} from "./request-guard";
import type { AuthEnvironment } from "./service";
import { readAccountIdentity } from "./session";

const endpoints = new Map([
  ["/sign-in/email", "POST"],
  ["/get-session", "GET"],
  ["/sign-out", "POST"],
  ["/revoke-sessions", "POST"],
  ["/change-password", "POST"],
  ["/admin/invite", "POST"],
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
authRoutes.all("/api/v1/auth/*", async (c) => {
  const path = new URL(c.req.url).pathname.slice("/api/v1/auth".length);
  const fail = (status: 400 | 401 | 403 | 404 | 409 | 429 | 503) =>
    c.json(
      {
        error: {
          code: `AUTH_${status}`,
          message:
            status === 429
              ? "操作过于频繁，请稍后重试"
              : status === 409
                ? "该邮箱已有账户，请勿重复邀请"
                : status === 503
                  ? "登录服务暂不可用，请稍后重试"
                  : "请求未完成，请检查登录信息或权限",
        },
      },
      status,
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
      allowMobileSignIn: path === "/sign-in/email",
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
    async function forward(data: object) {
      const headers = new Headers(c.req.raw.headers);
      headers.delete("content-length");
      const response = await auth.handler(
        new Request(c.req.url, {
          method: "POST",
          headers,
          body: JSON.stringify(data),
        }),
      );
      if (!response.ok) return fail(response.status === 401 ? 401 : 400);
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
    if (path === "/sign-in/email") {
      const parsed = loginSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      if (
        !(await permit(c.env.KEYORA_DB, `login:${parsed.data.email}`, 10, 300))
      )
        return fail(429);
      return forward(parsed.data);
    }
    const account = await readAccountIdentity({
      auth,
      db: c.env.KEYORA_DB,
      headers: c.req.raw.headers,
    });
    if (!account) return path === "/get-session" ? c.json(null) : fail(401);
    if (path === "/get-session")
      return c.json({
        user: { email: account.email, role: account.role },
        vault: "locked",
      });
    if (path === "/change-password") {
      const parsed = passwordChangeSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      return forward({ ...parsed.data, revokeOtherSessions: true });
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
      const initialPassword = generateInitialPassword();
      try {
        await provisionAccount(c.env.KEYORA_DB, {
          email: parsed.data.email,
          password: initialPassword,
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
      return c.json({ email: parsed.data.email, initialPassword }, 201);
    }
    return forward({});
  } catch {
    return fail(503);
  }
});
