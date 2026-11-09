import { z } from "zod";

const sessionSchema = z
  .object({ user: z.object({ email: z.email() }), vault: z.literal("locked") })
  .nullable();
export async function getAccountSession() {
  const response = await fetch("/api/v1/auth/get-session", {
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("无法检查登录状态，请稍后重试。");
  return sessionSchema.parse(await response.json());
}
export async function authenticate(path: string, body: object, token?: string) {
  const response = await fetch(`/api/v1/auth/${path}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "x-turnstile-token": token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? "操作过于频繁，请稍后重试。"
        : response.status === 503
          ? "登录服务暂不可用，请稍后重试。"
          : "无法完成登录。请检查验证码和邀请资格后重试。",
    );
}
export async function getSiteKey() {
  const response = await fetch("/api/v1/auth/config", { cache: "no-store" });
  if (!response.ok) throw new Error("无法加载登录验证，请刷新重试。");
  return z
    .object({ siteKey: z.string().nullable() })
    .parse(await response.json()).siteKey;
}
