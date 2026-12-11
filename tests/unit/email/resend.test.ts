import { afterEach, describe, expect, it, vi } from "vitest";
import type { SendEmailInput } from "../../../src/worker/email/resend";
import { sendEmail } from "../../../src/worker/email/resend";

const message = {
  subject: "Keyora 登录验证码：482913",
  html: '<html lang="zh-CN"><body>验证码 482913</body></html>',
  text: "验证码 482913",
};

function input(overrides: Partial<SendEmailInput> = {}): SendEmailInput {
  return {
    to: "member@example.com",
    idempotencyKey: "otp/sign-in/member@example.com/1765432100000",
    tags: [{ name: "category", value: "otp" }],
    message,
    ...overrides,
  };
}

/** 在假时钟下运行重试逻辑，避免测试真实等待指数退避。 */
async function withFakeTimers<T>(operation: () => Promise<T>): Promise<T> {
  vi.useFakeTimers();
  try {
    const pending = operation();
    await vi.advanceTimersByTimeAsync(5_000);
    return await pending;
  } finally {
    vi.useRealTimers();
  }
}

afterEach(() => vi.restoreAllMocks());

describe("sendEmail 配置与请求", () => {
  it("未配置 RESEND_API_KEY 时绝不发起网络请求", async () => {
    const network = vi.spyOn(globalThis, "fetch");
    const result = await sendEmail({}, input());
    expect(network).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: false,
      code: "EMAIL_NOT_CONFIGURED",
      retryable: false,
      message: "邮件服务暂未配置",
    });
  });

  it("携带 Bearer、幂等键并同时发送 html 与 text", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));
    const result = await sendEmail(
      {
        RESEND_API_KEY: "re_test_key",
        RESEND_FROM: "Keyora <hello@mail.keyora.example.com>",
        RESEND_REPLY_TO: "support@keyora.example.com",
      },
      input(),
    );
    expect(result).toEqual({ ok: true });
    expect(network).toHaveBeenCalledTimes(1);
    const [, init] = network.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer re_test_key");
    expect(headers.get("Idempotency-Key")).toBe(
      "otp/sign-in/member@example.com/1765432100000",
    );
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.from).toBe("Keyora <hello@mail.keyora.example.com>");
    expect(body.to).toEqual(["member@example.com"]);
    expect(body.reply_to).toBe("support@keyora.example.com");
    expect(body.html).toContain("482913");
    expect(body.text).toContain("482913");
    expect(body.tags).toEqual([{ name: "category", value: "otp" }]);
  });

  it("幂等键超过 256 字符时被截断", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));
    await sendEmail(
      { RESEND_API_KEY: "re_test_key" },
      input({ idempotencyKey: "k".repeat(300) }),
    );
    const [, init] = network.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("Idempotency-Key")).toHaveLength(256);
  });
});

describe("sendEmail 重试策略", () => {
  it("对 429 与 5xx 以同一幂等键指数退避重试，最多 3 次后返回可重试失败", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 500 }));
    const result = await withFakeTimers(() =>
      sendEmail({ RESEND_API_KEY: "re_test_key" }, input()),
    );
    expect(network).toHaveBeenCalledTimes(3);
    const keys = network.mock.calls.map(([, init]) =>
      new Headers((init as RequestInit).headers).get("Idempotency-Key"),
    );
    expect(new Set(keys).size).toBe(1);
    expect(result).toEqual({
      ok: false,
      code: "EMAIL_SEND_FAILED",
      retryable: true,
      message: "邮件服务繁忙，请稍后重试",
    });
  });

  it("429 后重试成功即返回成功", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 429 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const result = await withFakeTimers(() =>
      sendEmail({ RESEND_API_KEY: "re_test_key" }, input()),
    );
    expect(network).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: true });
  });

  it("其余 4xx 不重试并返回不可重试失败", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 422 }));
    const result = await sendEmail({ RESEND_API_KEY: "re_test_key" }, input());
    expect(network).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      ok: false,
      code: "EMAIL_SEND_FAILED",
      retryable: false,
      message: "邮件发送失败，请稍后重试",
    });
  });

  it("网络异常按重试策略处理且错误信息不泄露邮件内容", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new TypeError("network down"));
    const result = await withFakeTimers(() =>
      sendEmail({ RESEND_API_KEY: "re_test_key" }, input()),
    );
    expect(network).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.retryable).toBe(true);
      expect(result.message).not.toContain("482913");
      expect(result.message).not.toContain(message.subject);
    }
  });
});
