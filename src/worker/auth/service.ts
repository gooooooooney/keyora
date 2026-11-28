import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/auth-schema";
import { invited } from "./invitations";

export type AuthEnvironment = {
  KEYORA_DB: D1Database;
  AUTH_SECRET: string;
  AUTH_ORIGIN: string;
};
export function createAuth(env: AuthEnvironment) {
  return betterAuth({
    appName: "Keyora",
    baseURL: env.AUTH_ORIGIN,
    basePath: "/api/v1/auth",
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.AUTH_ORIGIN],
    plugins: [bearer({ requireSignature: true })],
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
