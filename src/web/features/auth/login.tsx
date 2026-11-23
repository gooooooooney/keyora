import { zodResolver } from "@hookform/resolvers/zod";
import { type ReactNode, useState } from "react";
import { useForm } from "react-hook-form";
import { authenticate } from "../../../adapters/http/auth/client";
import { loginSchema } from "../../../contracts/auth";

import { Button } from "../../ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";
import { Field, FieldGroup, FieldLabel } from "../../ui/field";
import { Input } from "../../ui/input";

export function AccountLogin({
  onLogin,
  notice,
}: {
  onLogin(): Promise<void>;
  notice: ReactNode;
}) {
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
  const feedback =
    error || (errors.email || errors.password ? "请检查邮箱和登录密码。" : "");
  return (
    <Card className="border-solid">
      <CardHeader>
        <CardTitle id="auth-title" role="heading" aria-level={1}>
          登录 Keyora
        </CardTitle>
        <CardDescription>使用受邀邮箱和登录密码继续。</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <FieldGroup>
            {notice}
            <Field data-invalid={Boolean(errors.email)} data-disabled={busy}>
              <FieldLabel htmlFor="login-email">邮箱</FieldLabel>
              <Input
                id="login-email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "login-error" : undefined}
                {...register("email")}
                disabled={busy}
              />
            </Field>
            <Field data-invalid={Boolean(errors.password)} data-disabled={busy}>
              <FieldLabel htmlFor="login-password">登录密码</FieldLabel>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? "login-error" : undefined}
                {...register("password")}
                disabled={busy}
              />
            </Field>
            <Field>
              {feedback && (
                <p
                  id="login-error"
                  className="text-sm text-destructive"
                  role="alert"
                >
                  {feedback}
                </p>
              )}
              <Button type="submit" disabled={busy}>
                {busy ? "正在登录…" : "登录"}
              </Button>
            </Field>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
