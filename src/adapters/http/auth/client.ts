import {
  accountSessionSchema,
  invitationResultSchema,
  mobileAuthResultSchema,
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

export function createAuthTransport(options: AuthTransportOptions = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? "");
  const request = options.request ?? fetch;
  const credentials = options.credentials ?? "same-origin";

  async function headers(extra?: Record<string, string>) {
    const custom = options.getHeaders ? await options.getHeaders() : {};
    return { ...custom, ...extra };
  }

  async function getAccountSession() {
    const response = await request(`${baseUrl}/api/v1/auth/get-session`, {
      credentials,
      cache: "no-store",
      headers: await headers(),
    });
    if (!response.ok) throw new Error("无法检查登录状态，请稍后重试。");
    return accountSessionSchema.parse(await response.json());
  }

  async function authenticate(path: string, body: object) {
    const response = await request(`${baseUrl}/api/v1/auth/${path}`, {
      method: "POST",
      credentials,
      cache: "no-store",
      headers: await headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    });
    if (!response.ok)
      throw new Error(
        response.status === 429
          ? "操作过于频繁，请稍后重试。"
          : response.status === 409
            ? "该邮箱已有账户，请勿重复邀请。"
            : response.status === 503
              ? "登录服务暂不可用，请稍后重试。"
              : "请求未完成，请检查密码或账户权限。",
      );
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

  return {
    getAccountSession,
    authenticate,
    signIn,
    signOut,
    revokeSessions,
    changePassword,
    inviteAccount,
  };
}

const defaultAuthTransport = createAuthTransport();

export const getAccountSession = defaultAuthTransport.getAccountSession;
export const authenticate = defaultAuthTransport.authenticate;
export const inviteAccount = defaultAuthTransport.inviteAccount;
