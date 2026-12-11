import { type FormEvent, useEffect, useState } from "react";
import {
  authenticate,
  resetPasswordWithOtp,
  sendVerificationOtp,
} from "../../../adapters/http/auth/client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";

import { cn } from "../../ui/cn";
import { useNoticeToast } from "../../ui/sonner";

const OTP_RESEND_SECONDS = 60;

type SecurityMode = "password" | "otp";

export function AccountSecurity({
  email,
  onSessionChanged,
}: {
  email: string;
  onSessionChanged(): Promise<void>;
}) {
  const [mode, setMode] = useState<SecurityMode>("password");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useNoticeToast(notice);

  // 通过邮箱验证码设置 / 重置登录密码
  const [otp, setOtp] = useState("");
  const [otpNewPassword, setOtpNewPassword] = useState("");
  const [otpConfirmation, setOtpConfirmation] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpSendBusy, setOtpSendBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  const mismatch = confirmation.length > 0 && newPassword !== confirmation;
  const otpMismatch =
    otpConfirmation.length > 0 && otpConfirmation !== otpNewPassword;

  function switchMode(next: SecurityMode) {
    setMode(next);
    setError("");
    setNotice("");
  }

  function clearPasswordForm() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmation("");
  }

  function clearOtpForm() {
    setOtp("");
    setOtpNewPassword("");
    setOtpConfirmation("");
  }

  async function submit() {
    if (mismatch) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await authenticate("change-password", { currentPassword, newPassword });
      clearPasswordForm();
      setNotice("登录密码已更新，其他设备的会话已退出。");
      await onSessionChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "密码更新失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendOtp() {
    setOtpSendBusy(true);
    setError("");
    setNotice("");
    try {
      await sendVerificationOtp(email, "forget-password");
      setOtpSent(true);
      setSecondsLeft(OTP_RESEND_SECONDS);
      setNotice("验证码已发送，请查收邮箱");
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "验证码发送失败，请稍后重试。",
      );
    } finally {
      setOtpSendBusy(false);
    }
  }

  async function submitOtpReset(event: FormEvent) {
    event.preventDefault();
    if (otpMismatch || otpNewPassword.length < 12) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await resetPasswordWithOtp(email, otp, otpNewPassword);
      clearOtpForm();
      setOtpSent(false);
      const message = "登录密码已更新，所有设备已退出，请重新登录";
      setNotice(message);
      window.dispatchEvent(
        new CustomEvent("keyora-login-notice", { detail: `${message}。` }),
      );
      await onSessionChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "密码重置失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  const options: { value: SecurityMode; label: string }[] = [
    { value: "password", label: "使用当前登录密码修改" },
    { value: "otp", label: "通过邮箱验证码设置/重置" },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>修改登录密码</h2>
        </CardTitle>
        <CardDescription>
          此操作只更新账户的登录密码。密码库使用独立的主密码。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div
          role="tablist"
          aria-label="修改登录密码方式"
          className="mb-5 grid w-full grid-cols-1 gap-1 rounded-lg bg-muted p-1 text-muted-foreground sm:grid-cols-2"
        >
          {options.map((option) => {
            const active = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchMode(option.value)}
                className={cn(
                  "inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-3 text-sm font-medium transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        {notice && (
          <p className="field-help" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {mode === "password" && (
          <form
            className="flex flex-col items-start [&>.field]:w-full"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label className="field">
              当前登录密码
              <input
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
                value={currentPassword}
                onChange={(event) => {
                  setCurrentPassword(event.target.value);
                  setError("");
                  setNotice("");
                }}
                disabled={busy}
              />
            </label>
            <label className="field">
              新登录密码
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={128}
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  setError("");
                  setNotice("");
                }}
                disabled={busy}
                aria-describedby="password-help"
              />
            </label>
            <p id="password-help" className="field-help">
              至少 12 个字符。修改成功后，其他设备会退出登录。
            </p>
            <label className="field">
              确认新登录密码
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={128}
                value={confirmation}
                onChange={(event) => {
                  setConfirmation(event.target.value);
                  setError("");
                }}
                disabled={busy}
                aria-invalid={mismatch || undefined}
                aria-describedby={
                  mismatch ? "confirm-password-error" : undefined
                }
              />
              {mismatch && (
                <span
                  id="confirm-password-error"
                  className="form-error"
                  role="alert"
                >
                  两次输入的新密码不一致。
                </span>
              )}
            </label>
            <button
              className="button primary"
              type="submit"
              disabled={busy || mismatch}
            >
              {busy ? "正在更新…" : "更新登录密码"}
            </button>
          </form>
        )}
        {mode === "otp" && (
          <form
            className="flex flex-col items-start [&>.field]:w-full"
            onSubmit={submitOtpReset}
          >
            <p className="field-help">
              适用于首次通过邮箱验证码免密登录、尚未设置登录密码的账户。登录密码与密码库主密码相互独立，设置或重置登录密码不会影响密码库。
            </p>
            <label className="field">
              账户邮箱
              <input type="email" value={email} readOnly autoComplete="off" />
            </label>
            <label className="field">
              <span className="flex items-center justify-between gap-2">
                验证码
                <button
                  className="text-button"
                  type="button"
                  disabled={otpSendBusy || secondsLeft > 0}
                  onClick={() => void sendOtp()}
                >
                  {otpSendBusy
                    ? "正在发送…"
                    : secondsLeft > 0
                      ? `${secondsLeft}s 后重发`
                      : otpSent
                        ? "重新发送"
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
                  setNotice("");
                }}
                disabled={busy}
              />
            </label>
            <label className="field">
              新登录密码
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={128}
                value={otpNewPassword}
                onChange={(event) => {
                  setOtpNewPassword(event.target.value);
                  setError("");
                  setNotice("");
                }}
                disabled={busy}
                aria-describedby="otp-password-help"
              />
            </label>
            <p id="otp-password-help" className="field-help">
              至少 12 个字符。重置成功后，所有设备会退出登录。
            </p>
            <label className="field">
              确认新登录密码
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={128}
                value={otpConfirmation}
                onChange={(event) => {
                  setOtpConfirmation(event.target.value);
                  setError("");
                }}
                disabled={busy}
                aria-invalid={otpMismatch || undefined}
                aria-describedby={otpMismatch ? "otp-confirm-error" : undefined}
              />
              {otpMismatch && (
                <span
                  id="otp-confirm-error"
                  className="form-error"
                  role="alert"
                >
                  两次输入的新密码不一致。
                </span>
              )}
            </label>
            <button
              className="button primary"
              type="submit"
              disabled={
                busy ||
                otpMismatch ||
                otp.length !== 6 ||
                otpNewPassword.length < 12
              }
            >
              {busy ? "正在更新…" : "重置登录密码"}
            </button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
