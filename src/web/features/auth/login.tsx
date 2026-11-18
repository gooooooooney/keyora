import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { authenticate } from "../../../adapters/http/auth/client";
import { loginSchema } from "../../../contracts/auth";

export function AccountLogin({ onLogin }: { onLogin(): Promise<void> }) {
  const {
    register,
    handleSubmit,
    resetField,
    formState: { isSubmitting: busy, errors },
  } = useForm({
    defaultValues: { email: "", password: "" },
    resolver: zodResolver(loginSchema),
  });
  const [error, setError] = useState("");
  const submit = handleSubmit(async (credentials) => {
    setError("");
    try {
      await authenticate("sign-in/email", credentials);
      resetField("password");
      await onLogin();
    } catch (error) {
      setError(error instanceof Error ? error.message : "登录失败，请重试。");
    }
  });
  return (
    <>
      <h1 id="auth-title">登录 Keyora</h1>
      <p className="auth-description">
        仅限管理员邀请的用户。使用邮箱和管理员提供的初始密码登录。
      </p>
      <form onSubmit={submit}>
        <label className="field">
          邮箱
          <input
            type="email"
            autoComplete="username"
            required
            maxLength={254}
            {...register("email")}
            disabled={busy}
          />
        </label>
        <label className="field">
          登录密码
          <input
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
            {...register("password")}
            disabled={busy}
          />
        </label>
        {(error || errors.email || errors.password) && (
          <p className="form-error" role="alert">
            {error || "请检查邮箱和登录密码。"}
          </p>
        )}
        <button className="button primary full" type="submit" disabled={busy}>
          {busy ? "正在登录…" : "登录"}
        </button>
      </form>
    </>
  );
}
