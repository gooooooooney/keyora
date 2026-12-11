import { zodResolver } from "@hookform/resolvers/zod";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import {
  authenticate,
  resetPasswordWithOtp,
  sendVerificationOtp,
  signInWithOtp,
} from "../../../adapters/http/auth/client";
import { loginSchema } from "../../../contracts/auth";

import { Button } from "../../ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";
import { cn } from "../../ui/cn";
import { Field, FieldGroup, FieldLabel } from "../../ui/field";
import { Input } from "../../ui/input";

const OTP_RESEND_SECONDS = 60;

type LoginMode = "password" | "otp";
type LoginView = LoginMode | "forgot";

/** 发送验证码后的 60 秒重发冷却。 */
function useResendCooldown() {
  const [secondsLeft, setSecondsLeft] = useState(0);
  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);
  return { secondsLeft, start: () => setSecondsLeft(OTP_RESEND_SECONDS) };
}

function LoginModeTabs({
  mode,
  onChange,
}: {
  mode: LoginMode;
  onChange: (mode: LoginMode) => void;
}) {
  const options: { value: LoginMode; label: string }[] = [
    { value: "password", label: "密码登录" },
    { value: "otp", label: "验证码登录" },
  ];
  return (
    <div
      role="tablist"
      aria-label="登录方式"
      className="grid w-full grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-muted-foreground"
    >
      {options.map((option) => {
        const active = mode === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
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
  );
}

function OtpSendButton({
  id,
  label,
  pending,
  disabled,
  secondsLeft,
  onClick,
}: {
  id: string;
  label: string;
  pending: boolean;
  disabled: boolean;
  secondsLeft: number;
  onClick: () => void;
}) {
  return (
    <Button
      id={id}
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0"
      disabled={disabled || pending || secondsLeft > 0}
      onClick={onClick}
    >
      {pending
        ? "正在发送…"
        : secondsLeft > 0
          ? `${secondsLeft}s 后重发`
          : label}
    </Button>
  );
}

export function AccountLogin({
  onLogin,
  notice,
}: {
  onLogin(): Promise<void>;
  notice: ReactNode;
}) {
  const [view, setView] = useState<LoginView>("password");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const {
    register,
    handleSubmit,
    resetField,
    setValue,
    formState: { isSubmitting: passwordBusy, errors },
  } = useForm({
    defaultValues: { email: "", password: "" },
    resolver: zodResolver(loginSchema),
  });

  // 验证码登录
  const [otpEmail, setOtpEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpSendBusy, setOtpSendBusy] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const loginCooldown = useResendCooldown();

  // 忘记登录密码
  const [resetEmail, setResetEmail] = useState("");
  const [resetOtp, setResetOtp] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [resetSendBusy, setResetSendBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const resetCooldown = useResendCooldown();

  const resetMismatch =
    resetConfirmation.length > 0 && resetConfirmation !== resetPassword;

  function switchView(next: LoginView) {
    setView(next);
    setError("");
    setStatus("");
  }

  const submitPassword = handleSubmit(async (credentials) => {
    setError("");
    setStatus("");
    try {
      await authenticate("sign-in/email", credentials);
      resetField("password");
      await onLogin();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "登录失败，请重试。",
      );
    }
  });

  async function sendLoginOtp() {
    if (!otpEmail.trim()) {
      setError("请先填写邮箱。");
      return;
    }
    setOtpSendBusy(true);
    setError("");
    setStatus("");
    try {
      await sendVerificationOtp(otpEmail.trim(), "sign-in");
      setOtpSent(true);
      loginCooldown.start();
      setStatus("验证码已发送，请查收邮箱");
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

  async function submitLoginOtp(event: FormEvent) {
    event.preventDefault();
    if (otp.length !== 6 || otpBusy) return;
    setOtpBusy(true);
    setError("");
    setStatus("");
    try {
      await signInWithOtp(otpEmail.trim(), otp);
      setOtp("");
      await onLogin();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "登录失败，请重试。",
      );
    } finally {
      setOtpBusy(false);
    }
  }

  async function sendResetOtp() {
    if (!resetEmail.trim()) {
      setError("请先填写邮箱。");
      return;
    }
    setResetSendBusy(true);
    setError("");
    setStatus("");
    try {
      await sendVerificationOtp(resetEmail.trim(), "forget-password");
      setResetSent(true);
      resetCooldown.start();
      setStatus("验证码已发送，请查收邮箱");
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "验证码发送失败，请稍后重试。",
      );
    } finally {
      setResetSendBusy(false);
    }
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault();
    if (resetMismatch || resetPassword.length < 12) return;
    setResetBusy(true);
    setError("");
    setStatus("");
    try {
      await resetPasswordWithOtp(resetEmail.trim(), resetOtp, resetPassword);
      setValue("email", resetEmail.trim());
      setResetEmail("");
      setResetOtp("");
      setResetPassword("");
      setResetConfirmation("");
      setResetSent(false);
      setView("password");
      setStatus("登录密码已重置，请使用新密码重新登录。");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "密码重置失败，请重试。",
      );
    } finally {
      setResetBusy(false);
    }
  }

  const validationFeedback =
    errors.email || errors.password ? "请检查邮箱和登录密码。" : "";
  return (
    <Card className="border-solid">
      <CardHeader>
        <CardTitle id="auth-title" role="heading" aria-level={1}>
          登录 Keyora
        </CardTitle>
        <CardDescription>使用受邀邮箱继续。</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          {notice}
          {view !== "forgot" ? (
            <LoginModeTabs mode={view} onChange={switchView} />
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 w-fit"
              onClick={() => switchView("password")}
            >
              返回登录
            </Button>
          )}
          {status && (
            <p className="text-sm text-muted-foreground" role="status">
              {status}
            </p>
          )}
          {(error || (view === "password" && validationFeedback)) && (
            <p
              id="login-error"
              className="text-sm text-destructive"
              role="alert"
            >
              {error || validationFeedback}
            </p>
          )}
          {view === "password" && (
            <form onSubmit={submitPassword} className="contents">
              <Field data-invalid={Boolean(errors.email)}>
                <FieldLabel htmlFor="login-email">邮箱</FieldLabel>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  required
                  maxLength={254}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={error ? "login-error" : undefined}
                  {...register("email")}
                  disabled={passwordBusy}
                />
              </Field>
              <Field data-invalid={Boolean(errors.password)}>
                <FieldLabel htmlFor="login-password">登录密码</FieldLabel>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={error ? "login-error" : undefined}
                  {...register("password")}
                  disabled={passwordBusy}
                />
              </Field>
              <Field>
                <Button type="submit" disabled={passwordBusy}>
                  {passwordBusy ? "正在登录…" : "登录"}
                </Button>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="-ml-1 w-fit px-0"
                  disabled={passwordBusy}
                  onClick={() => switchView("forgot")}
                >
                  忘记登录密码？
                </Button>
              </Field>
            </form>
          )}
          {view === "otp" && (
            <form onSubmit={submitLoginOtp}>
              <FieldGroup>
                <p className="text-sm text-muted-foreground">
                  受邀用户首次登录可直接使用邮箱验证码。
                </p>
                <Field>
                  <FieldLabel htmlFor="login-otp-email">邮箱</FieldLabel>
                  <Input
                    id="login-otp-email"
                    type="email"
                    autoComplete="username"
                    required
                    maxLength={254}
                    value={otpEmail}
                    onChange={(event) => {
                      setOtpEmail(event.target.value);
                      setError("");
                    }}
                    disabled={otpSendBusy}
                  />
                </Field>
                <Field>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="login-otp">验证码</FieldLabel>
                    <OtpSendButton
                      id="login-otp-send"
                      label={otpSent ? "重新发送" : "发送验证码"}
                      pending={otpSendBusy}
                      disabled={!otpEmail.trim()}
                      secondsLeft={loginCooldown.secondsLeft}
                      onClick={() => void sendLoginOtp()}
                    />
                  </div>
                  <Input
                    id="login-otp"
                    className="tracking-[0.4em]"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    minLength={6}
                    maxLength={6}
                    value={otp}
                    onChange={(event) =>
                      setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    disabled={otpSendBusy || otpBusy}
                  />
                </Field>
                <Button type="submit" disabled={otp.length !== 6 || otpBusy}>
                  {otpBusy ? "正在登录…" : "使用验证码登录"}
                </Button>
              </FieldGroup>
            </form>
          )}
          {view === "forgot" && (
            <form onSubmit={submitReset}>
              <FieldGroup>
                <p className="text-sm text-muted-foreground">
                  此操作仅重置登录密码，不会更改密码库主密码；重置成功后所有设备需重新登录。
                </p>
                <Field>
                  <FieldLabel htmlFor="reset-email">邮箱</FieldLabel>
                  <Input
                    id="reset-email"
                    type="email"
                    autoComplete="username"
                    required
                    maxLength={254}
                    value={resetEmail}
                    onChange={(event) => {
                      setResetEmail(event.target.value);
                      setError("");
                    }}
                    disabled={resetSendBusy}
                  />
                </Field>
                <Field>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="reset-otp">验证码</FieldLabel>
                    <OtpSendButton
                      id="reset-otp-send"
                      label={resetSent ? "重新发送" : "发送重置验证码"}
                      pending={resetSendBusy}
                      disabled={!resetEmail.trim()}
                      secondsLeft={resetCooldown.secondsLeft}
                      onClick={() => void sendResetOtp()}
                    />
                  </div>
                  <Input
                    id="reset-otp"
                    className="tracking-[0.4em]"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    minLength={6}
                    maxLength={6}
                    value={resetOtp}
                    onChange={(event) =>
                      setResetOtp(
                        event.target.value.replace(/\D/g, "").slice(0, 6),
                      )
                    }
                    disabled={resetSendBusy}
                  />
                </Field>
                <Field
                  data-invalid={
                    resetPassword.length > 0 && resetPassword.length < 12
                  }
                >
                  <FieldLabel htmlFor="reset-password">新登录密码</FieldLabel>
                  <Input
                    id="reset-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={128}
                    value={resetPassword}
                    onChange={(event) => {
                      setResetPassword(event.target.value);
                      setError("");
                    }}
                    disabled={resetBusy}
                  />
                </Field>
                <Field data-invalid={resetMismatch}>
                  <FieldLabel htmlFor="reset-confirmation">
                    确认新登录密码
                  </FieldLabel>
                  <Input
                    id="reset-confirmation"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={128}
                    value={resetConfirmation}
                    onChange={(event) => {
                      setResetConfirmation(event.target.value);
                      setError("");
                    }}
                    disabled={resetBusy}
                    aria-invalid={resetMismatch || undefined}
                  />
                  {resetMismatch && (
                    <p className="text-sm text-destructive" role="alert">
                      两次输入的新密码不一致。
                    </p>
                  )}
                  {!resetMismatch && (
                    <p className="text-xs text-muted-foreground">
                      至少 12 个字符。登录密码与密码库主密码相互独立。
                    </p>
                  )}
                </Field>
                <Button
                  type="submit"
                  disabled={
                    resetBusy ||
                    resetMismatch ||
                    resetOtp.length !== 6 ||
                    resetPassword.length < 12
                  }
                >
                  {resetBusy ? "正在重置…" : "重置登录密码"}
                </Button>
              </FieldGroup>
            </form>
          )}
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
