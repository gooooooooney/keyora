import type { OtpPurpose } from "../../../contracts/auth";
import {
  accountSessionSchema,
  invitationResultSchema,
  mobileAuthResultSchema,
  resendInviteResultSchema,
} from "../../../contracts/auth";

export type AuthTransportOptions = {
  baseUrl?: string;
  request?: typeof fetch;
  credentials?: RequestCredentials;
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
};

export type AuthTransport = ReturnType<typeof createAuthTransport>;

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

const STATUS_FALLBACKS: Record<number, string> = {
  400: "请求未完成，请检查输入信息。",
  401: "登录状态已失效，请重新登录。",
  403: "没有执行该操作的权限。",
  404: "请求的接口不存在。",
  409: "该邮箱已有账户，请勿重复邀请。",
  413: "请求内容过大。",
  429: "操作过于频繁，请稍后重试。",
  503: "登录服务暂不可用，请稍后重试。",
};

async function readServerErrorMessage(
  response: Response,
): Promise<string | null> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object") {
      const message = (data as { error?: { message?: unknown } }).error
        ?.message;
      if (typeof message === "string" && message.trim().length > 0)
        return message;
    }
  } catch {
    // 响应体不是 JSON 或无法解析时回退到状态码文案。
  }
  return null;
}

export function createAuthTransport(options: AuthTransportOptions = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? "");
  const request = options.request ?? fetch;
  const credentials = options.credentials ?? "same-origin";

  async function headers(extra?: Record<string, string>) {
    const custom = options.getHeaders ? await options.getHeaders() : {};
    return { ...custom, ...extra };
  }

  async function getAccountSession(options?: { timeoutMs?: number }) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(0, options?.timeoutMs ?? 4000),
    );
    try {
      const response = await request(`${baseUrl}/api/v1/auth/get-session`, {
        credentials,
        cache: "no-store",
        signal: controller.signal,
        headers: await headers(),
      });
      if (!response.ok) throw new Error("无法检查登录状态，请稍后重试。");
      return accountSessionSchema.parse(await response.json());
    } catch (error) {
      if (controller.signal.aborted)
        throw new Error("检查登录状态超时，请稍后重试。");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function authenticate(path: string, body: object) {
    const response = await request(`${baseUrl}/api/v1/auth/${path}`, {
      method: "POST",
      credentials,
      cache: "no-store",
      headers: await headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const serverMessage = await readServerErrorMessage(response);
      throw new Error(
        serverMessage ??
          STATUS_FALLBACKS[response.status] ??
          "请求未完成，请检查密码或账户权限。",
      );
    }
    return response;
  }

  async function signIn(email: string, password: string) {
    const response = await authenticate("sign-in/email", { email, password });
    return mobileAuthResultSchema.parse(await response.json());
  }

  async function signOut() {
    await authenticate("sign-out", {});
  }

  async function revokeSessions() {
    await authenticate("revoke-sessions", {});
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    const response = await authenticate("change-password", {
      currentPassword,
      newPassword,
    });
    return mobileAuthResultSchema.parse(await response.json());
  }

  async function inviteAccount(email: string) {
    return invitationResultSchema.parse(
      await (await authenticate("admin/invite", { email })).json(),
    );
  }

  async function resendInvitation(email: string) {
    return resendInviteResultSchema.parse(
      await (await authenticate("admin/invite/resend", { email })).json(),
    );
  }

  async function sendVerificationOtp(email: string, type: OtpPurpose) {
    await authenticate("email-otp/send-verification-otp", { email, type });
  }

  async function signInWithOtp(email: string, otp: string) {
    const response = await authenticate("sign-in/email-otp", { email, otp });
    return mobileAuthResultSchema.parse(await response.json());
  }

  async function resetPasswordWithOtp(
    email: string,
    otp: string,
    newPassword: string,
  ) {
    await authenticate("email-otp/reset-password", {
      email,
      otp,
      newPassword,
    });
  }

  async function verifyEmailWithOtp(otp: string) {
    const response = await authenticate("email-otp/verify-email", { otp });
    return mobileAuthResultSchema.parse(await response.json());
  }

  return {
    getAccountSession,
    authenticate,
    signIn,
    signOut,
    revokeSessions,
    changePassword,
    inviteAccount,
    resendInvitation,
    sendVerificationOtp,
    signInWithOtp,
    resetPasswordWithOtp,
    verifyEmailWithOtp,
  };
}

const defaultAuthTransport = createAuthTransport();

export const getAccountSession = defaultAuthTransport.getAccountSession;
export const authenticate = defaultAuthTransport.authenticate;
export const inviteAccount = defaultAuthTransport.inviteAccount;
export const resendInvitation = defaultAuthTransport.resendInvitation;
export const sendVerificationOtp = defaultAuthTransport.sendVerificationOtp;
export const signInWithOtp = defaultAuthTransport.signInWithOtp;
export const resetPasswordWithOtp = defaultAuthTransport.resetPasswordWithOtp;
export const verifyEmailWithOtp = defaultAuthTransport.verifyEmailWithOtp;
