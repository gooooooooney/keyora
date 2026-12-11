export type EmailEnvironment = {
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESEND_REPLY_TO?: string;
};

export type EmailMessage = { subject: string; html: string; text: string };

export type EmailTag = { name: string; value: string };

export type SendEmailInput = {
  to: string;
  /** Resend 幂等键，格式 `<event-type>/<entity-id>`，重试期间保持不变。 */
  idempotencyKey: string;
  tags: EmailTag[];
  message: EmailMessage;
};

export type SendEmailErrorCode = "EMAIL_NOT_CONFIGURED" | "EMAIL_SEND_FAILED";

export type SendEmailResult =
  | { ok: true }
  | {
      ok: false;
      code: SendEmailErrorCode;
      retryable: boolean;
      message: string;
    };

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "Keyora <hello@mail.keyora.gooney.app>";
const IDEMPOTENCY_KEY_MAX = 256;
/** 首次请求 + 最多 2 次指数退避重试，复用同一 Idempotency-Key。 */
const MAX_ATTEMPTS = 3;

const MESSAGES = {
  notConfigured: "邮件服务暂未配置",
  retryableFailure: "邮件服务繁忙，请稍后重试",
  permanentFailure: "邮件发送失败，请稍后重试",
} as const;

function clampIdempotencyKey(key: string): string {
  const normalized = key.trim();
  return normalized.slice(0, IDEMPOTENCY_KEY_MAX);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function retryableFailure(): SendEmailResult {
  return {
    ok: false,
    code: "EMAIL_SEND_FAILED",
    retryable: true,
    message: MESSAGES.retryableFailure,
  };
}

function permanentFailure(): SendEmailResult {
  return {
    ok: false,
    code: "EMAIL_SEND_FAILED",
    retryable: false,
    message: MESSAGES.permanentFailure,
  };
}

/**
 * 调用 Resend 发送邮件。
 *
 * - 未配置 `RESEND_API_KEY` 时绝不发起 fetch，直接返回 `EMAIL_NOT_CONFIGURED`。
 * - 仅对 429、5xx 与网络异常做最多 2 次指数退避重试；其余 4xx（400/401/403/409/422 等）不重试。
 * - 永远不在日志或错误信息中输出 OTP 或邮件正文。
 */
export async function sendEmail(
  env: EmailEnvironment,
  input: SendEmailInput,
): Promise<SendEmailResult> {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey)
    return {
      ok: false,
      code: "EMAIL_NOT_CONFIGURED",
      retryable: false,
      message: MESSAGES.notConfigured,
    };
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "Idempotency-Key": clampIdempotencyKey(input.idempotencyKey),
  };
  const replyTo = env.RESEND_REPLY_TO?.trim();
  const body = JSON.stringify({
    from: env.RESEND_FROM?.trim() || DEFAULT_FROM,
    to: [input.to],
    subject: input.message.subject,
    html: input.message.html,
    text: input.message.text,
    tags: input.tags,
    ...(replyTo ? { reply_to: replyTo } : {}),
  });
  let lastResult = retryableFailure();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 0) await delay(500 * 2 ** (attempt - 1));
    try {
      const response = await fetch(RESEND_ENDPOINT, {
        method: "POST",
        headers,
        body,
      });
      if (response.ok) return { ok: true };
      if (response.status === 429 || response.status >= 500) {
        lastResult = retryableFailure();
        continue;
      }
      return permanentFailure();
    } catch {
      lastResult = retryableFailure();
    }
  }
  return lastResult;
}
