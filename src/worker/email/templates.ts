import type { OtpPurpose } from "../../contracts/auth";
import type { EmailMessage } from "./resend";

export type { OtpPurpose };

export type OtpEmailInput = {
  type: OtpPurpose;
  otp: string;
  expiresMinutes: number;
  appOrigin: string;
};

export type InvitationEmailInput = {
  appOrigin: string;
  recipientEmail: string;
  inviterEmail?: string;
};

export type SecurityAlertEvent =
  | "password_changed"
  | "password_reset"
  | "sessions_revoked"
  | "vault_keys_rotated"
  | "account_deleted";

export type SecurityAlertInput = {
  event: SecurityAlertEvent;
  occurredAt: Date;
  clientKind: "web" | "mobile";
  appOrigin: string;
};

const SANS = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif`;
const MONO = `'SFMono-Regular',ui-monospace,'JetBrains Mono',Menlo,Consolas,'Liberation Mono',monospace`;

const COLORS = {
  canvas: "#fafafa",
  card: "#ffffff",
  border: "#e4e4e7",
  subtle: "#f4f4f5",
  primary: "#18181b",
  secondary: "#52525b",
  muted: "#71717a",
} as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeHref(origin: string): string {
  const cleaned = Array.from(origin.trim())
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return (
        code > 31 &&
        character !== '"' &&
        character !== "'" &&
        character !== "<" &&
        character !== ">" &&
        character !== "\\" &&
        character !== " "
      );
    })
    .join("");
  return /^https?:\/\//i.test(cleaned) ? cleaned : "https://keyora.gooney.app";
}

function paragraph(text: string, color = COLORS.secondary): string {
  return `<p style="margin:0 0 14px;font-family:${SANS};font-size:15px;line-height:1.65;color:${color};">${text}</p>`;
}

function mutedNote(text: string): string {
  return `<p style="margin:14px 0 0;font-family:${SANS};font-size:13px;line-height:1.6;color:${COLORS.muted};">${text}</p>`;
}

function noticeBox(html: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:16px 0 0;"><tr><td style="padding:12px 14px;background-color:${COLORS.subtle};border:1px solid ${COLORS.border};border-radius:8px;font-family:${SANS};font-size:13px;line-height:1.65;color:${COLORS.secondary};">${html}</td></tr></table>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 6px;"><tr><td style="background-color:${COLORS.primary};border-radius:8px;"><a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:13px 22px;font-family:${SANS};font-size:14px;font-weight:600;line-height:1.25;color:${COLORS.card};text-decoration:none;border-radius:8px;">${escapeHtml(label)}</a></td></tr></table>`;
}

function divider(): string {
  return `<div style="height:1px;line-height:1px;font-size:0;background-color:${COLORS.border};">&nbsp;</div>`;
}

/** 「登录密码与密码库主密码相互独立」的固定安全说明。 */
function zeroKnowledgeNote(): string {
  return noticeBox(
    `<strong style="color:${COLORS.primary};">安全说明：</strong>Keyora 的登录密码与密码库主密码相互独立，修改登录密码不会影响密码库；密码库主密码仅你自己掌握，Keyora 无法查看或找回。`,
  );
}

/** 「非本人操作请及时撤销所有设备会话」的固定提示。 */
function unauthorizedNote(action = "操作"): string {
  return mutedNote(
    `如果这不是你的${action}，请立即登录 Keyora 撤销所有设备会话，并联系管理员处理。`,
  );
}

function formatOccurredAt(value: Date): string {
  const formatter = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${formatter.format(value)}（北京时间）`;
}

function clientLabel(kind: "web" | "mobile"): string {
  return kind === "mobile" ? "移动应用端" : "网页端";
}

type LayoutInput = {
  title: string;
  preheader: string;
  scenarioLabel: string;
  heading: string;
  contentHtml: string;
  appOrigin: string;
  /** preheader 之后正文之外的最底部说明（不含固定落款）。 */
  footnotesHtml?: string;
};

function displayHost(origin: string): string {
  try {
    return new URL(safeHref(origin)).host;
  } catch {
    return "keyora.gooney.app";
  }
}

function layout(input: LayoutInput): string {
  return `<!DOCTYPE html>
<html lang="zh-CN" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(input.title)}</title>
</head>
<body style="margin:0;padding:0;width:100%;background-color:${COLORS.canvas};">
<div lang="zh-CN" dir="ltr" style="margin:0;padding:32px 12px;width:100%;background-color:${COLORS.canvas};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;visibility:hidden;opacity:0;height:0;width:0;font-size:1px;line-height:1px;color:transparent;">${escapeHtml(input.preheader)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;"><tr><td align="center" style="padding:0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:560px;max-width:100%;background-color:${COLORS.card};border:1px solid ${COLORS.border};border-radius:12px;">
<tr><td style="padding:28px 32px 0 32px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;"><tr>
<td align="left" style="font-family:${SANS};vertical-align:middle;"><span style="display:inline-block;background-color:${COLORS.primary};color:${COLORS.card};border-radius:6px;padding:5px 9px;font-size:13px;font-weight:700;line-height:1;letter-spacing:0.5px;">K</span><span style="margin-left:8px;vertical-align:middle;font-size:15px;font-weight:600;color:${COLORS.primary};">Keyora</span></td>
<td align="right" style="font-family:${SANS};vertical-align:middle;"><span style="display:inline-block;padding:3px 9px;background-color:${COLORS.subtle};border:1px solid ${COLORS.border};border-radius:999px;font-size:12px;font-weight:500;line-height:1.3;color:${COLORS.secondary};">${escapeHtml(input.scenarioLabel)}</span></td>
</tr></table>
</td></tr>
<tr><td style="padding:22px 32px 0 32px;">${divider()}</td></tr>
<tr><td style="padding:24px 32px 4px 32px;">
<h1 style="margin:0 0 16px;font-family:${SANS};font-size:20px;line-height:1.45;font-weight:600;color:${COLORS.primary};">${escapeHtml(input.heading)}</h1>
${input.contentHtml}
</td></tr>
<tr><td style="padding:20px 32px 28px 32px;">${divider()}${input.footnotesHtml ?? ""}${mutedNote("这封邮件由 Keyora 自动发送，请勿直接回复。")}</td></tr>
</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:560px;max-width:100%;"><tr><td align="center" style="padding:18px 4px 0 4px;font-family:${SANS};font-size:12px;line-height:1.6;color:${COLORS.muted};">Keyora · 端到端加密密码库 · <a href="${escapeHtml(safeHref(input.appOrigin))}" style="color:${COLORS.muted};text-decoration:underline;">访问 ${escapeHtml(displayHost(input.appOrigin))}</a></td></tr></table>
</td></tr></table>
</div>
</body>
</html>`;
}

function renderOtpBox(otp: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:4px 0 6px;"><tr><td align="center" style="padding:22px 16px;background-color:${COLORS.subtle};border:1px solid ${COLORS.border};border-radius:10px;"><span style="font-family:${MONO};font-size:32px;line-height:1.1;font-weight:700;letter-spacing:8px;color:${COLORS.primary};">${escapeHtml(otp)}</span></td></tr></table>`;
}

function textLines(lines: string[]): string {
  return `${lines.join("\n\n")}\n`;
}

const OTP_SCENARIOS: Record<
  OtpPurpose,
  {
    title: string;
    subject: (otp: string) => string;
    heading: string;
    scenarioLabel: string;
    action: string;
    preheader: string;
  }
> = {
  "sign-in": {
    title: "登录 Keyora 的验证码",
    subject: (otp) => `Keyora 登录验证码：${otp}`,
    heading: "使用验证码登录",
    scenarioLabel: "登录验证",
    action: "登录",
    preheader: "输入邮件中的 6 位验证码即可登录 Keyora，验证码 10 分钟内有效。",
  },
  "forget-password": {
    title: "重置 Keyora 登录密码的验证码",
    subject: (otp) => `Keyora 密码重置验证码：${otp}`,
    heading: "重置登录密码",
    scenarioLabel: "密码重置",
    action: "重置登录密码",
    preheader:
      "使用邮件中的 6 位验证码重置 Keyora 登录密码，验证码 10 分钟内有效。",
  },
  "email-verification": {
    title: "验证 Keyora 邮箱的验证码",
    subject: (otp) => `Keyora 邮箱验证码：${otp}`,
    heading: "验证你的邮箱",
    scenarioLabel: "邮箱验证",
    action: "邮箱验证",
    preheader: "输入邮件中的 6 位验证码完成 Keyora 邮箱验证，10 分钟内有效。",
  },
};

export function renderOtpEmail(input: OtpEmailInput): EmailMessage {
  const scenario = OTP_SCENARIOS[input.type];
  const otp = input.otp.trim();
  const origin = safeHref(input.appOrigin);
  const expires = Math.max(1, Math.round(input.expiresMinutes));
  const extraNote =
    input.type === "forget-password"
      ? `${zeroKnowledgeNote()}${unauthorizedNote("重置请求")}`
      : mutedNote("如果这不是你的操作，请忽略此邮件并确认账户安全。");
  const html = layout({
    title: scenario.title,
    preheader: scenario.preheader,
    scenarioLabel: scenario.scenarioLabel,
    heading: scenario.heading,
    appOrigin: origin,
    contentHtml: `${paragraph(`使用以下 6 位验证码完成${scenario.action}，验证码 <strong style="color:${COLORS.primary};">${expires} 分钟</strong>内有效：`)}${renderOtpBox(otp)}${mutedNote(
      `验证码仅发送给账户邮箱，请勿向任何人透露。Keyora 工作人员绝不会索要验证码。`,
    )}${extraNote}`,
    footnotesHtml: "",
  });
  const text = textLines([
    `Keyora — ${scenario.heading}`,
    `使用以下 6 位验证码完成${scenario.action}，验证码 ${expires} 分钟内有效：`,
    otp,
    "为保护账户安全，请勿向任何人透露验证码，Keyora 工作人员绝不会索要验证码。",
    input.type === "forget-password"
      ? "安全说明：Keyora 的登录密码与密码库主密码相互独立；如果这不是你的操作，请立即登录 Keyora 撤销所有设备的会话。"
      : "如果这不是你的操作，请忽略此邮件。",
    `打开 Keyora：${origin}`,
    "这封邮件由 Keyora 自动发送，请勿直接回复。",
  ]);
  return { subject: scenario.subject(otp), html, text };
}

export function renderInvitationEmail(
  input: InvitationEmailInput,
): EmailMessage {
  const recipient = input.recipientEmail.trim();
  const inviter = input.inviterEmail?.trim();
  const origin = safeHref(input.appOrigin);
  const intro = inviter
    ? `${escapeHtml(inviter)} 邀请你使用 Keyora —— 端到端加密的密码管理工具。账户已为你创建，无需设置初始密码。`
    : `你受邀使用 Keyora —— 端到端加密的密码管理工具。账户已为你创建，无需设置初始密码。`;
  const html = layout({
    title: "你已受邀加入 Keyora",
    preheader:
      "受邀加入 Keyora 端到端加密密码库，使用邮箱验证码即可完成首次登录。",
    scenarioLabel: "账户邀请",
    heading: "你已受邀加入 Keyora",
    appOrigin: origin,
    contentHtml: `${paragraph(intro)}<ol style="margin:0 0 18px;padding:0 0 0 20px;font-family:${SANS};font-size:15px;line-height:1.8;color:${COLORS.secondary};"><li>打开 Keyora 登录页（网页端或移动 App）</li><li>选择「验证码登录」，输入邮箱 <strong style="color:${COLORS.primary};">${escapeHtml(recipient)}</strong></li><li>输入邮件中的 6 位验证码，即可完成首次登录</li></ol>${button(origin, "打开 Keyora 登录")}${zeroKnowledgeNote()}${mutedNote(
      "首次登录无需设置登录密码；如需设置或修改，请登录后前往「账户安全」。非本人操作请及时撤销所有设备会话，或忽略此邮件并联系管理员。",
    )}`,
  });
  const text = textLines([
    inviter
      ? `${inviter} 邀请你使用 Keyora —— 端到端加密的密码管理工具，账户已为你创建，无需设置初始密码。`
      : "你受邀使用 Keyora —— 端到端加密的密码管理工具，账户已为你创建，无需设置初始密码。",
    `1. 打开 Keyora 登录页（${origin}）`,
    `2. 选择「验证码登录」，输入邮箱 ${recipient}`,
    "3. 输入邮件中的 6 位验证码，即可完成首次登录",
    "安全说明：Keyora 的登录密码与密码库主密码相互独立；密码库主密码仅你自己掌握，Keyora 无法查看或找回。",
    "非本人操作请及时撤销所有设备会话；如果你并不认识邀请人，请忽略此邮件并联系管理员。",
    "这封邮件由 Keyora 自动发送，请勿直接回复。",
  ]);
  return {
    subject: inviter ? `${inviter} 邀请你加入 Keyora` : "你已受邀加入 Keyora",
    html,
    text,
  };
}

const SECURITY_EVENTS: Record<
  SecurityAlertEvent,
  {
    subject: string;
    heading: string;
    scenarioLabel: string;
    description: string;
    preheader: string;
    title: string;
  }
> = {
  password_changed: {
    title: "你的 Keyora 登录密码已修改",
    subject: "你的 Keyora 登录密码已修改",
    heading: "登录密码已修改",
    scenarioLabel: "安全提醒",
    description:
      "你的 Keyora 登录密码已通过密码修改流程更新，历史会话已全部退出。",
    preheader:
      "你的 Keyora 登录密码刚刚被修改，如非本人操作请立即撤销所有设备会话。",
  },
  password_reset: {
    title: "你的 Keyora 登录密码已重置",
    subject: "你的 Keyora 登录密码已重置",
    heading: "登录密码已重置",
    scenarioLabel: "安全提醒",
    description:
      "你的 Keyora 登录密码已通过邮箱验证码重置成功，所有历史会话已全部退出。",
    preheader:
      "你的 Keyora 登录密码刚刚被重置，如非本人操作请立即撤销所有设备会话。",
  },
  sessions_revoked: {
    title: "你的 Keyora 已退出所有设备",
    subject: "你的 Keyora 已退出所有设备",
    heading: "已撤销所有设备会话",
    scenarioLabel: "安全提醒",
    description: "你账户的所有登录会话已被撤销，所有设备需要重新登录。",
    preheader:
      "你的 Keyora 账户已退出所有设备，如非本人操作请立即检查账户安全。",
  },
  vault_keys_rotated: {
    title: "你的 Keyora 密码库密钥已轮换",
    subject: "你的 Keyora 密码库密钥已轮换",
    heading: "密码库密钥已轮换",
    scenarioLabel: "安全提醒",
    description:
      "你的密码库主密钥与恢复密钥已轮换完成，新的恢复密钥已生效，旧密钥不再可用。",
    preheader:
      "你的 Keyora 密码库密钥刚刚轮换，如非本人操作请立即撤销所有设备会话。",
  },
  account_deleted: {
    title: "你的 Keyora 账户已注销",
    subject: "你的 Keyora 账户已注销",
    heading: "账户已注销",
    scenarioLabel: "安全提醒",
    description:
      "你的 Keyora 账户已申请永久注销，密码库数据将在宽限期后彻底清除且无法恢复。",
    preheader: "你的 Keyora 账户已申请注销，如非本人操作请立即联系管理员处理。",
  },
};

export function renderSecurityAlertEmail(
  input: SecurityAlertInput,
): EmailMessage {
  const event = SECURITY_EVENTS[input.event];
  const origin = safeHref(input.appOrigin);
  const occurred = formatOccurredAt(input.occurredAt);
  const client = clientLabel(input.clientKind);
  const html = layout({
    title: event.title,
    preheader: event.preheader,
    scenarioLabel: event.scenarioLabel,
    heading: event.heading,
    appOrigin: origin,
    contentHtml: `${paragraph(event.description)}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:0 0 16px;"><tr><td style="padding:12px 14px;background-color:${COLORS.subtle};border:1px solid ${COLORS.border};border-radius:8px;font-family:${SANS};font-size:13px;line-height:1.75;color:${COLORS.secondary};"><strong style="color:${COLORS.primary};">发生时间：</strong>${escapeHtml(occurred)}<br><strong style="color:${COLORS.primary};">操作来源：</strong>${escapeHtml(client)}</td></tr></table>${paragraph(
      `如非本人操作，请立即前往 <a href="${escapeHtml(origin)}" target="_blank" style="color:${COLORS.primary};font-weight:600;text-decoration:underline;">Keyora 账户安全页</a> 修改登录密码并撤销所有设备的会话。`,
    )}${zeroKnowledgeNote()}`,
  });
  const text = textLines([
    `Keyora — ${event.heading}`,
    event.description,
    `发生时间：${occurred}`,
    `发生设备：${client}`,
    `如非本人操作，请立即登录 Keyora（${origin}）修改登录密码并撤销所有设备的会话。`,
    "安全说明：Keyora 的登录密码与密码库主密码相互独立；非本人操作请及时撤销所有设备会话。",
    "这封邮件由 Keyora 自动发送，请勿直接回复。",
  ]);
  return { subject: event.subject, html, text };
}
