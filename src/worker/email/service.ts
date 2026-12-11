import type { EmailEnvironment } from "./resend";
import { sendEmail } from "./resend";
import {
  type OtpPurpose,
  renderInvitationEmail,
  renderOtpEmail,
  renderSecurityAlertEmail,
  type SecurityAlertEvent,
} from "./templates";

export type EmailOutcome = { ok: boolean; error?: string };

export class EmailDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

function idempotencyKey(eventType: string, entityId: string): string {
  return `${eventType}/${entityId}`.slice(0, 256);
}

function outcome(result: Awaited<ReturnType<typeof sendEmail>>): EmailOutcome {
  return result.ok ? { ok: true } : { ok: false, error: result.message };
}

/** 幂等键：默认 `invitation/<邮箱>`；重发邀请使用独立 event + 时间戳，避免 Resend 幂等去重。 */
export async function sendInvitationEmail(
  env: EmailEnvironment,
  input: {
    to: string;
    appOrigin: string;
    inviterEmail?: string;
    idempotencyEvent?: string;
  },
): Promise<EmailOutcome> {
  const message = renderInvitationEmail({
    appOrigin: input.appOrigin,
    recipientEmail: input.to,
    inviterEmail: input.inviterEmail,
  });
  return outcome(
    await sendEmail(env, {
      to: input.to,
      idempotencyKey: idempotencyKey(
        input.idempotencyEvent ?? "invitation",
        input.to,
      ),
      tags: [
        { name: "category", value: "invitation" },
        { name: "product", value: "keyora" },
      ],
      message,
    }),
  );
}

/**
 * 发送 6 位邮箱验证码。若 Resend 明确返回失败（如 Key 无效或域名未验证），
 * 抛出受控 `EmailDeliveryError` 供路由层返回 503，避免前端误以为发送成功。
 */
export async function sendOtpEmail(
  env: EmailEnvironment,
  input: {
    to: string;
    type: OtpPurpose | "change-email";
    otp: string;
    expiresMinutes: number;
    appOrigin: string;
  },
): Promise<void> {
  const purpose: OtpPurpose =
    input.type === "change-email" ? "email-verification" : input.type;
  const message = renderOtpEmail({
    type: purpose,
    otp: input.otp,
    expiresMinutes: input.expiresMinutes,
    appOrigin: input.appOrigin,
  });
  const result = await sendEmail(env, {
    to: input.to,
    // 时间戳保证同一次发送（含重试）幂等，同时允许同邮箱多次真实发送。
    idempotencyKey: idempotencyKey(
      "otp",
      `${purpose}/${input.to}/${Date.now()}`,
    ),
    tags: [
      { name: "category", value: "otp" },
      { name: "purpose", value: purpose },
    ],
    message,
  });
  if (!result.ok) throw new EmailDeliveryError(result.message);
}

/**
 * 发送高敏操作安全提醒。未配置 `RESEND_API_KEY` 时静默 return（零 fetch），
 * 异常内部捕获，永不影响主业务响应。
 */
export async function sendSecurityAlertEmail(
  env: EmailEnvironment,
  input: {
    to: string;
    event: SecurityAlertEvent;
    occurredAt: Date;
    clientKind: "web" | "mobile";
    appOrigin: string;
  },
): Promise<void> {
  try {
    const message = renderSecurityAlertEmail({
      event: input.event,
      occurredAt: input.occurredAt,
      clientKind: input.clientKind,
      appOrigin: input.appOrigin,
    });
    await sendEmail(env, {
      to: input.to,
      idempotencyKey: idempotencyKey(
        "security",
        `${input.event}/${input.to}/${input.occurredAt.getTime()}`,
      ),
      tags: [
        { name: "category", value: "security" },
        { name: "event", value: input.event },
      ],
      message,
    });
  } catch {
    // 安全通知绝不能影响主业务。
  }
}

/** 将任务交给 Workers `waitUntil` 后台执行；异常已在任务内部捕获，永不阻塞响应。 */
export function scheduleBackground(
  executionCtx:
    | { waitUntil(promise: Promise<unknown>): void }
    | null
    | undefined,
  task: () => Promise<unknown>,
): void {
  const promise = task().catch(() => {});
  if (executionCtx && typeof executionCtx.waitUntil === "function")
    executionCtx.waitUntil(promise);
}

/** 读取 Hono 上下文的 executionCtx；在无 Workers 运行时的测试环境中返回 null。 */
export function backgroundContext(context: {
  readonly executionCtx: unknown;
}): { waitUntil(promise: Promise<unknown>): void } | null {
  try {
    const ctx = context.executionCtx as
      | { waitUntil?: unknown }
      | undefined
      | null;
    return ctx && typeof ctx.waitUntil === "function"
      ? (ctx as { waitUntil(promise: Promise<unknown>): void })
      : null;
  } catch {
    return null;
  }
}
