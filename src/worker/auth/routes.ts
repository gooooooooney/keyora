import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  inviteSchema,
  loginSchema,
  passwordChangeSchema,
  roleSchema,
} from "../../contracts/auth";
import { invited } from "./invitations";
import type { AuthEnvironment } from "./service";

const endpoints = new Map([
  ["/sign-in/email", "POST"],
  ["/get-session", "GET"],
  ["/sign-out", "POST"],
  ["/revoke-sessions", "POST"],
  ["/change-password", "POST"],
  ["/admin/invite", "POST"],
]);
async function permit(
  db: D1Database,
  key: string,
  max: number,
  seconds: number,
) {
  const now = Date.now();
  await db.prepare("DELETE FROM auth_limits WHERE resetAt<=?").bind(now).run();
  return Boolean(
    await db
      .prepare(
        `INSERT INTO auth_limits(key,count,resetAt) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN resetAt<=? THEN 1 ELSE count+1 END,resetAt=CASE WHEN resetAt<=? THEN excluded.resetAt ELSE resetAt END WHERE resetAt<=? OR count<? RETURNING count`,
      )
      .bind(key, now + seconds * 1000, now, now, now, max)
      .first(),
  );
}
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
    (c.req.header("origin") !== c.env.AUTH_ORIGIN ||
      c.req.header("sec-fetch-site") === "cross-site")
  )
    return fail(403);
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
      outputHeaders.delete("content-length");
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
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session || !(await invited(c.env.KEYORA_DB, session.user.email)))
      return path === "/get-session" ? c.json(null) : fail(401);
    const access = await c.env.KEYORA_DB.prepare(
      "SELECT role FROM auth_access WHERE userId=?",
    )
      .bind(session.user.id)
      .first();
    const parsedRole = z.object({ role: roleSchema }).safeParse(access);
    if (!parsedRole.success)
      return path === "/get-session" ? c.json(null) : fail(401);
    if (path === "/get-session")
      return c.json({
        user: { email: session.user.email, role: parsedRole.data.role },
        vault: "locked",
      });
    if (path === "/change-password") {
      const parsed = passwordChangeSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      return forward({ ...parsed.data, revokeOtherSessions: true });
    }
    if (path === "/admin/invite") {
      if (parsedRole.data.role !== "superadmin") return fail(403);
      const parsed = inviteSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      if (
        !(await permit(c.env.KEYORA_DB, `invite:${session.user.id}`, 30, 3600))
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
            userId: session.user.id,
            sessionId: session.session.id,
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
