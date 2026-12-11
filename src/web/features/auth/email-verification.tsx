import { type FormEvent, useEffect, useState } from "react";
import {
  sendVerificationOtp,
  verifyEmailWithOtp,
} from "../../../adapters/http/auth/client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";

const OTP_RESEND_SECONDS = 60;

export function EmailVerificationCard({
  email,
  emailVerified,
  onSessionChanged,
}: {
  email: string;
  emailVerified: boolean;
  onSessionChanged(): Promise<void>;
}) {
  const [verified, setVerified] = useState(emailVerified);
  const [otp, setOtp] = useState("");
  const [sendBusy, setSendBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => setVerified(emailVerified), [emailVerified]);

  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  async function sendOtp() {
    setSendBusy(true);
    setError("");
    setStatus("");
    try {
      await sendVerificationOtp(email, "email-verification");
      setSecondsLeft(OTP_RESEND_SECONDS);
      setStatus("验证码已发送，请查收邮箱");
    } catch (sendError) {
      setStatus("");
      setError(
        sendError instanceof Error
          ? sendError.message
          : "验证码发送失败，请稍后重试。",
      );
    } finally {
      setSendBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await verifyEmailWithOtp(otp);
      setVerified(true);
      setOtp("");
      setStatus("邮箱已完成验证");
      await onSessionChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "验证失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>邮箱验证</h2>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <span className="break-all">{email}</span>
          <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium">
            {verified ? "已验证" : "未验证"}
          </span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {verified ? (
          <p className="field-help">
            该邮箱已完成验证，可用于验证码登录、密码重置及接收安全提醒。
          </p>
        ) : (
          <form
            className="flex flex-col items-start [&>.field]:w-full"
            onSubmit={submit}
          >
            <p className="field-help">
              验证后可用于验证码登录、密码重置及接收安全提醒。
            </p>
            <label className="field">
              <span className="flex items-center justify-between gap-2">
                验证码
                <button
                  className="text-button"
                  type="button"
                  disabled={sendBusy || secondsLeft > 0}
                  onClick={() => void sendOtp()}
                >
                  {sendBusy
                    ? "正在发送…"
                    : secondsLeft > 0
                      ? `${secondsLeft}s 后重发`
                      : "发送验证码"}
                </button>
              </span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                minLength={6}
                maxLength={6}
                value={otp}
                onChange={(event) => {
                  setOtp(event.target.value.replace(/\D/g, "").slice(0, 6));
                  setError("");
                }}
                disabled={busy}
              />
            </label>
            {status && (
              <p className="field-help" role="status">
                {status}
              </p>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="button primary"
              type="submit"
              disabled={busy || otp.length !== 6}
            >
              {busy ? "正在验证…" : "完成验证"}
            </button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
