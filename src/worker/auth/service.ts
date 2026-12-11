import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer, emailOTP } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/auth-schema";
import { invited } from "./invitations";

export type AuthEnvironment = {
  KEYORA_DB: D1Database;
  AUTH_SECRET: string;
  AUTH_ORIGIN: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESEND_REPLY_TO?: string;
};
export const OTP_EXPIRES_SECONDS = 600;
export const OTP_EXPIRES_MINUTES = 10;
export function createAuth(env: AuthEnvironment) {
  return betterAuth({
    appName: "Keyora",
    baseURL: env.AUTH_ORIGIN,
    basePath: "/api/v1/auth",
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.AUTH_ORIGIN],
    plugins: [
      bearer({ requireSignature: true }),
      emailOTP({
        otpLength: 6,
        expiresIn: OTP_EXPIRES_SECONDS,
        allowedAttempts: 5,
        disableSignUp: true,
        storeOTP: "hashed",
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: async ({ email, otp, type }) => {
          // 未配置 RESEND_API_KEY 时静默跳过（零 fetch）；
          // 同步 OTP 端点已在路由层提前返回 503，不会走到这里。
          const { sendOtpEmail } = await import("../email/service");
          await sendOtpEmail(env, {
            to: email,
            type,
            otp,
            expiresMinutes: OTP_EXPIRES_MINUTES,
            appOrigin: env.AUTH_ORIGIN,
          });
        },
      }),
    ],
    database: drizzleAdapter(drizzle(env.KEYORA_DB), {
      provider: "sqlite",
      schema,
      transaction: false,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 7,
      maxPasswordLength: 128,
      requireEmailVerification: false,
    },
    logger: { disabled: true },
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
      session: {
        create: {
          before: async (session) => {
            const row = await env.KEYORA_DB.prepare(
              "SELECT u.email FROM auth_user u JOIN auth_access a ON a.userId=u.id WHERE u.id=?",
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
  });
}
