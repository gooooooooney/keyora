import { Hono } from "hono";
import { z } from "zod";
import { invited } from "./invitations";
import type { AuthEnvironment } from "./service";

const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((value) => value.trim().toLowerCase()),
  otp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  type: z.literal("sign-in").optional(),
});
const turnstile = z.object({
  success: z.boolean(),
  hostname: z.string().optional(),
  action: z.string().optional(),
});
const publicPaths = new Set([
  "/email-otp/send-verification-otp",
  "/sign-in/email-otp",
]);
const sessionPaths = new Set(["/get-session", "/sign-out", "/revoke-sessions"]);

async function permit(
  db: D1Database,
  key: string,
  max: number,
  seconds: number,
) {
  const now = Date.now();
  await db
    .prepare("DELETE FROM auth_limits WHERE resetAt <= ?")
    .bind(now)
    .run();
  const result = await db
    .prepare(`INSERT INTO auth_limits(key, count, resetAt) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN resetAt <= ? THEN 1 ELSE count + 1 END,
    resetAt = CASE WHEN resetAt <= ? THEN excluded.resetAt ELSE resetAt END
    WHERE resetAt <= ? OR count < ? RETURNING count`)
    .bind(key, now + seconds * 1000, now, now, now, max)
    .first();
  return Boolean(result);
}

export const authRoutes = new Hono<{ Bindings: AuthEnvironment }>();
authRoutes.all("/api/v1/auth/*", async (c) => {
  const path = new URL(c.req.url).pathname.slice("/api/v1/auth".length);
  const fail = (status: 400 | 401 | 403 | 404 | 429 | 503) =>
    c.json(
      {
        error: {
          code: `AUTH_${status}`,
          message:
            status === 429
              ? "操作过于频繁，请稍后重试"
              : status === 503
                ? "登录服务暂不可用，请稍后重试"
                : "无法完成登录，请检查信息后重试",
        },
      },
      status,
    );
  if (path === "/config" && c.req.method === "GET")
    return c.json({ siteKey: c.env.TURNSTILE_SITE_KEY ?? null });
  if (!publicPaths.has(path) && !sessionPaths.has(path)) return fail(404);
  if (c.req.method !== (path === "/get-session" ? "GET" : "POST"))
    return fail(404);
  if (
    !c.env.KEYORA_DB ||
    !c.env.AUTH_SECRET ||
    c.env.AUTH_SECRET.length < 32 ||
    !c.env.AUTH_ORIGIN ||
    !c.env.EMAIL ||
    !c.env.TURNSTILE_SECRET
  )
    return fail(503);
  if (
    c.req.method === "POST" &&
    (c.req.header("origin") !== c.env.AUTH_ORIGIN ||
      c.req.header("sec-fetch-site") === "cross-site")
  )
    return fail(403);
  if (new URL(c.req.url).origin !== c.env.AUTH_ORIGIN) return fail(403);
  try {
    if (publicPaths.has(path)) {
      if (Number(c.req.header("content-length")) > 2048) return fail(400);
      const text = await c.req.text();
      if (text.length > 2048) return fail(400);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return fail(400);
      }
      const parsed = credentials.safeParse(body);
      if (
        !parsed.success ||
        (path === "/sign-in/email-otp" && !parsed.data.otp)
      )
        return fail(400);
      const { email } = parsed.data;
      const source = c.req.header("cf-connecting-ip") ?? "local";
      if (!(await permit(c.env.KEYORA_DB, `ip:${source}:${path}`, 30, 600)))
        return fail(429);
      if (
        !(await permit(
          c.env.KEYORA_DB,
          `email:${email}:${path}`,
          path.includes("send-") ? 1 : 10,
          path.includes("send-") ? 60 : 300,
        ))
      )
        return fail(429);
      if (!(await invited(c.env.KEYORA_DB, email))) return fail(403);
      const token = c.req.header("x-turnstile-token");
      if (!token || token.length > 2048) return fail(403);
      const verification = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({
            secret: c.env.TURNSTILE_SECRET,
            response: token,
            ...(source !== "local" ? { remoteip: source } : {}),
          }),
        },
      );
      const result = turnstile.parse(await verification.json());
      if (
        !result.success ||
        result.hostname !== new URL(c.env.AUTH_ORIGIN).hostname ||
        result.action !== "login"
      )
        return fail(403);
      const forwardedHeaders = new Headers(c.req.raw.headers);
      forwardedHeaders.delete("content-length");
      const request = new Request(c.req.url, {
        method: "POST",
        headers: forwardedHeaders,
        body: JSON.stringify({ ...parsed.data, type: "sign-in" }),
      });
      const { createAuth } = await import("./service");
      let deliveryFailed = false;
      const response = await createAuth(c.env, () => {
        deliveryFailed = true;
      }).handler(request);
      if (deliveryFailed) {
        await c.env.KEYORA_DB.prepare(
          "DELETE FROM auth_verification WHERE identifier = ?",
        )
          .bind(`sign-in-otp-${email}`)
          .run();
        return fail(503);
      }
      if (!response.ok) return fail(response.status === 429 ? 429 : 400);
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: response.headers,
      });
    }
    const { createAuth } = await import("./service");
    const auth = createAuth(c.env);
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session || !(await invited(c.env.KEYORA_DB, session.user.email)))
      return path === "/get-session" ? c.json(null) : fail(401);
    if (path === "/get-session")
      return c.json({ user: { email: session.user.email }, vault: "locked" });
    return await auth.handler(c.req.raw);
  } catch {
    return fail(503);
  }
});
