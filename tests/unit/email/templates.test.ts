import { describe, expect, it } from "vitest";
import {
  renderInvitationEmail,
  renderOtpEmail,
  renderSecurityAlertEmail,
} from "../../../src/worker/email/templates";

const origin = "https://keyora.example.com";

describe("OTP 邮件模板", () => {
  const input = {
    type: "sign-in" as const,
    otp: "482913",
    expiresMinutes: 10,
    appOrigin: origin,
  };
  const email = renderOtpEmail(input);

  it("主题与正文都包含 6 位验证码且纯文本版不含 HTML", () => {
    expect(email.subject).toContain("482913");
    expect(email.text).toContain("482913");
    expect(email.html).toContain("482913");
    expect(email.html).toContain("10 分钟");
    expect(email.text).toContain("10 分钟");
    expect(email.text).not.toMatch(/<\w+/);
    // 验证码在纯文本版中独立成行，便于直接复制。
    expect(email.text).toMatch(/(^|\n)482913(\n|$)/);
  });

  it("符合无障碍规范：lang、dir、title、preheader、唯一 h1 与表格 role", () => {
    expect(email.html).toMatch(/<html lang="zh-CN" dir="ltr">/);
    expect(email.html).toMatch(/<div lang="zh-CN" dir="ltr"/);
    expect(email.html).toContain("<title>");
    expect(email.html).toContain("display:none"); // preheader
    expect(email.html.match(/<h1/g)).toHaveLength(1);
    expect(email.html).toContain('role="presentation"');
  });

  it("三种用途使用各自的标题与说明", () => {
    expect(
      renderOtpEmail({ ...input, type: "forget-password" }).subject,
    ).toContain("密码重置");
    expect(
      renderOtpEmail({ ...input, type: "email-verification" }).html,
    ).toContain("验证你的邮箱");
    // 密码重置场景必须包含零知识边界说明。
    expect(
      renderOtpEmail({ ...input, type: "forget-password" }).html,
    ).toContain("登录密码与密码库主密码相互独立");
  });
});

describe("邮件模板 HTML 转义", () => {
  it("转义受邀邮箱与邀请人中的 HTML 特殊字符", () => {
    const email = renderInvitationEmail({
      appOrigin: origin,
      recipientEmail: "victim@example.com<script>alert(1)</script>",
      inviterEmail: `admin&"quoted"'<tag>@example.com`,
    });
    expect(email.html).not.toContain("<script>alert(1)</script>");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain(
      "admin&amp;&quot;quoted&quot;&#39;&lt;tag&gt;",
    );
    // 纯文本版按原样保留内容，不涉及 HTML 注入风险。
    expect(email.text).toContain("admin&");
    expect(email.html).not.toContain("onmouseover");
  });

  it("非法或包含控制字符的来源地址不会注入链接", () => {
    const email = renderInvitationEmail({
      appOrigin: `javascript:alert(1)" onmouseover="x`,
      recipientEmail: "member@example.com",
    });
    expect(email.html).not.toContain("javascript:");
    expect(email.html).not.toContain("onmouseover");
    // 回退到默认站点。
    expect(email.html).toMatch(/https:\/\/keyora\.gooney\.app/);
  });
});

describe("安全提醒邮件模板", () => {
  it("包含事件说明、发生时间、操作来源与零知识提示", () => {
    const email = renderSecurityAlertEmail({
      event: "password_reset",
      occurredAt: new Date("2026-12-01T08:30:00+08:00"),
      clientKind: "mobile",
      appOrigin: origin,
    });
    expect(email.subject).toBe("你的 Keyora 登录密码已重置");
    expect(email.html).toContain("登录密码已重置");
    expect(email.html).toContain("北京时间");
    expect(email.html).toContain("移动应用端");
    expect(email.html).toContain("登录密码与密码库主密码相互独立");
    expect(email.text).toContain("如非本人操作");
    expect(email.text).toContain(origin);
  });

  it("五种安全事件都提供主题与正文", () => {
    const events = [
      "password_changed",
      "password_reset",
      "sessions_revoked",
      "vault_keys_rotated",
      "account_deleted",
    ] as const;
    for (const event of events) {
      const email = renderSecurityAlertEmail({
        event,
        occurredAt: new Date(),
        clientKind: "web",
        appOrigin: origin,
      });
      expect(email.subject.length).toBeGreaterThan(0);
      expect(email.text).toContain("Keyora");
    }
  });
});

describe("邀请邮件模板", () => {
  it("引导受邀人使用邮箱验证码登录且不出现初始密码", () => {
    const email = renderInvitationEmail({
      appOrigin: origin,
      recipientEmail: "member@example.com",
      inviterEmail: "root@example.com",
    });
    expect(email.html).toContain("邮箱验证码");
    expect(email.text).toContain("验证码登录");
    // 不再下发任何初始密码，只提示无需设置初始密码。
    expect(email.html).not.toContain("初始密码为");
    expect(email.text).not.toContain("初始密码为");
    expect(email.html).toContain("无需设置初始密码");
    expect(email.subject).toContain("root@example.com");
  });
});
