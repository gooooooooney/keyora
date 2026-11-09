import {
  accountSessionSchema,
  invitationResultSchema,
} from "../../../contracts/auth";
export async function getAccountSession() {
  const response = await fetch("/api/v1/auth/get-session", {
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("无法检查登录状态，请稍后重试。");
  return accountSessionSchema.parse(await response.json());
}
export async function authenticate(path: string, body: object) {
  const response = await fetch(`/api/v1/auth/${path}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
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
export async function inviteAccount(email: string) {
  return invitationResultSchema.parse(
    await (await authenticate("admin/invite", { email })).json(),
  );
}
