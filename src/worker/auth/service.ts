import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import * as schema from "../db/auth-schema";
import { invited } from "./invitations";

export type AuthEnvironment = {
  KEYORA_DB: D1Database;
  AUTH_SECRET: string;
  AUTH_ORIGIN: string;
  AUTH_FROM: string;
  TURNSTILE_SECRET: string;
  TURNSTILE_SITE_KEY: string;
  EMAIL: {
    send(message: {
      from: string;
      to: string;
      subject: string;
      text: string;
    }): Promise<unknown>;
  };
};

export function createAuth(
  env: AuthEnvironment,
  onDeliveryFailure: () => void = () => {},
) {
  return betterAuth({
    appName: "Keyora",
    baseURL: env.AUTH_ORIGIN,
    basePath: "/api/v1/auth",
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.AUTH_ORIGIN],
    database: drizzleAdapter(drizzle(env.KEYORA_DB), {
      provider: "sqlite",
      schema,
      transaction: false,
    }),
    logger: { disabled: true },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (
          context.path === "/email-otp/send-verification-otp" ||
          context.path === "/sign-in/email-otp"
        ) {
          const body = z.object({ email: z.email() }).parse(context.body);
          if (!(await invited(env.KEYORA_DB, body.email.toLowerCase())))
            throw new APIError("FORBIDDEN", { message: "AUTH_DENIED" });
        }
      }),
    },
    session: { expiresIn: 60 * 60 * 24 * 7, cookieCache: { enabled: false } },
    advanced: {
      useSecureCookies: true,
      defaultCookieAttributes: {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
      },
    },
    rateLimit: { enabled: false },
    databaseHooks: {
      user: {
        create: {
          before: async (user) =>
            (await invited(env.KEYORA_DB, user.email)) ? { data: user } : false,
        },
      },
      session: {
        create: {
          before: async (session) => {
            const row = await env.KEYORA_DB.prepare(
              "SELECT email FROM auth_user WHERE id = ?",
            )
              .bind(session.userId)
              .first<{ email: string }>();
            return row && (await invited(env.KEYORA_DB, row.email))
              ? { data: session }
              : false;
          },
        },
      },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 5,
        storeOTP: {
          hash: async (otp) => {
            const key = await crypto.subtle.importKey(
              "raw",
              new TextEncoder().encode(env.AUTH_SECRET),
              { name: "HMAC", hash: "SHA-256" },
              false,
              ["sign"],
            );
            const signature = await crypto.subtle.sign(
              "HMAC",
              key,
              new TextEncoder().encode(otp),
            );
            return Array.from(new Uint8Array(signature), (byte) =>
              byte.toString(16).padStart(2, "0"),
            ).join("");
          },
        },
        async sendVerificationOTP({ email, otp }) {
          if (!(await invited(env.KEYORA_DB, email)))
            throw new Error("AUTH_DENIED");
          try {
            await env.EMAIL.send({
              from: env.AUTH_FROM,
              to: email,
              subject: "Keyora 登录验证码",
              text: `你的登录验证码为 ${otp}，5 分钟内有效。请勿转发。`,
            });
          } catch {
            onDeliveryFailure();
            throw new Error("MAIL_UNAVAILABLE");
          }
        },
      }),
    ],
  });
}
