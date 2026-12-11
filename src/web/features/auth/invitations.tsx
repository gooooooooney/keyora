import { useState } from "react";
import {
  inviteAccount,
  resendInvitation,
} from "../../../adapters/http/auth/client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";

type InvitationStatus =
  | { kind: "created"; email: string; sent: boolean; error?: string }
  | { kind: "resent"; email: string; sent: boolean; error?: string };

export function UserInvitations() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<InvitationStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [error, setError] = useState("");
  /** 提交已有账户邮箱（409）后记录该邮箱，提供一键重发邀请。 */
  const [conflictEmail, setConflictEmail] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    setStatus(null);
    setConflictEmail("");
    try {
      const result = await inviteAccount(email);
      setStatus({
        kind: "created",
        email: result.email,
        sent: result.emailSent,
        error: result.emailError,
      });
      setEmail("");
    } catch (submitError) {
      const message =
        submitError instanceof Error
          ? submitError.message
          : "邀请失败，请重试。";
      setError(message);
      if (message.includes("已有账户")) setConflictEmail(email.trim());
    } finally {
      setBusy(false);
    }
  }

  async function resend(target: string) {
    setResendBusy(true);
    setError("");
    try {
      const result = await resendInvitation(target);
      setStatus(
        result.emailSent
          ? { kind: "resent", email: result.email, sent: true }
          : {
              kind: "resent",
              email: result.email,
              sent: false,
              error: result.emailError,
            },
      );
    } catch (resendError) {
      setError(
        resendError instanceof Error
          ? resendError.message
          : "邀请邮件发送失败，请稍后重试。",
      );
    } finally {
      setResendBusy(false);
    }
  }

  return (
    <section
      className="management-page mx-auto flex w-full max-w-xl flex-col gap-6"
      aria-labelledby="users-title"
    >
      <h1 id="users-title">用户管理</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>邀请用户</h2>
          </CardTitle>
          <CardDescription>
            填写受邀人邮箱后，系统将自动发送邀请邮件，受邀人可直接使用邮箱验证码登录。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col items-start [&>.field]:w-full"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label className="field">
              受邀用户邮箱
              <input
                type="email"
                autoComplete="off"
                required
                maxLength={254}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError("");
                }}
                disabled={busy}
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="button primary" type="submit" disabled={busy}>
              {busy ? "正在创建…" : "发送邀请邮件"}
            </button>
          </form>
          {status && (
            <div className="invitation-result" role="status">
              {status.kind === "created" ? (
                status.sent ? (
                  <>
                    <p>已创建 {status.email} 并发送邀请邮件。</p>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={resendBusy}
                      onClick={() => void resend(status.email)}
                    >
                      {resendBusy ? "正在发送…" : "重新发送邀请邮件"}
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      已创建 {status.email}，但邀请邮件发送失败
                      {status.error ? `（${status.error}）` : ""}。
                    </p>
                    <button
                      className="button primary"
                      type="button"
                      disabled={resendBusy}
                      onClick={() => void resend(status.email)}
                    >
                      {resendBusy ? "正在重试…" : "重试发送邀请邮件"}
                    </button>
                  </>
                )
              ) : status.sent ? (
                <>
                  <p>已向 {status.email} 重新发送邀请邮件。</p>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={resendBusy}
                    onClick={() => void resend(status.email)}
                  >
                    {resendBusy ? "正在发送…" : "重新发送邀请邮件"}
                  </button>
                </>
              ) : (
                <>
                  <p>
                    邀请邮件发送失败{status.error ? `（${status.error}）` : ""}
                    ， 请稍后重试。
                  </p>
                  <button
                    className="button primary"
                    type="button"
                    disabled={resendBusy}
                    onClick={() => void resend(status.email)}
                  >
                    {resendBusy ? "正在重试…" : "重试发送邀请邮件"}
                  </button>
                </>
              )}
            </div>
          )}
          {conflictEmail && !status && (
            <div className="invitation-result" role="alert">
              <p>该邮箱已有账户，请勿重复邀请。</p>
              <button
                className="button secondary"
                type="button"
                disabled={resendBusy}
                onClick={() => void resend(conflictEmail)}
              >
                {resendBusy ? "正在发送…" : "向该邮箱重发邀请邮件"}
              </button>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
