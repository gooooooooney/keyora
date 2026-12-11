import { vi } from "vitest";

export type CapturedEmail = {
  to: string | undefined;
  subject: string | undefined;
  html: string | undefined;
  text: string | undefined;
  idempotencyKey: string | undefined;
};

/**
 * 拦截 Workers fetch 并模拟 Resend 成功响应，记录所有外发邮件正文，
 * 便于测试从 text 中提取 6 位验证码。
 */
export function captureOutgoingEmails() {
  const emails: CapturedEmail[] = [];
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, init) => {
      const headers = new Headers(init?.headers);
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
      } catch {
        body = {};
      }
      const to = body.to;
      emails.push({
        to: Array.isArray(to)
          ? String(to[0])
          : typeof to === "string"
            ? to
            : undefined,
        subject: typeof body.subject === "string" ? body.subject : undefined,
        html: typeof body.html === "string" ? body.html : undefined,
        text: typeof body.text === "string" ? body.text : undefined,
        idempotencyKey: headers.get("Idempotency-Key") ?? undefined,
      });
      return new Response(JSON.stringify({ id: "captured-email" }), {
        status: 200,
      });
    });
  return {
    emails,
    restore: () => spy.mockRestore(),
    /** 从发给指定邮箱的邮件 text 中提取 6 位验证码（独立成行的数字）。 */
    otpFor(email: string): string {
      const sent = [...emails]
        .reverse()
        .find((message) => message.to === email);
      const match = sent?.text?.match(/(^|\n)(\d{6})(\n|$)/);
      if (!match?.[2]) throw new Error(`尚未捕获到发给 ${email} 的验证码邮件`);
      return match[2];
    },
    /** 等待验证码邮件到达（兼容后台异步发送）。 */
    async otpForEventually(email: string): Promise<string> {
      return vi.waitFor(() => this.otpFor(email), { timeout: 5000 });
    },
  };
}
