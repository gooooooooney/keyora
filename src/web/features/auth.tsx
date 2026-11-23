import { ArrowRight, KeyRound, LockKeyhole } from "lucide-react";
import { useState } from "react";
import { DEMO_MASTER, DEMO_OTP, DEMO_RECOVERY } from "../../adapters/demo/seed";
import type { DemoController } from "../session/use-demo-session";
import { Button } from "../ui/button";
import { Field, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { PasswordField } from "./shared";

export function AuthScreen({ app }: { app: DemoController }) {
  const { phase } = app;
  const [email, setEmail] = useState("lin@example.com");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState(
    phase.kind === "locked" && phase.email === "lin@example.com"
      ? DEMO_MASTER
      : "",
  );
  const [confirm, setConfirm] = useState("");
  const [recovery, setRecovery] = useState("");
  const [saved, setSaved] = useState(false);
  if (phase.kind === "unlocked") return null;
  const titles = {
    locked: "解锁密码库",
    login: "登录 Keyora",
    verify: "验证你的邮箱",
    setup: "创建密码库",
    key: "保存恢复密钥",
    recover: "恢复密码库",
  };
  const descriptions = {
    locked: "你的账号，在需要时触手可及。",
    login: "仅限受邀邮箱。此处模拟邮件验证。",
    verify: phase.kind === "verify" ? `验证码已模拟发送至 ${phase.email}` : "",
    setup: "设置演示主密码。请勿使用任何真实密码。",
    key: "主密码和恢复密钥全部丢失后，密码库将无法恢复。",
    recover: "邮箱验证已完成。仍需恢复密钥才能恢复原密码库。",
  };
  function go(kind: "login" | "locked") {
    app.setNotice("");
    app.showAuth(
      kind === "login" ? { kind } : { kind, email: app.vaultEmail.current },
    );
  }
  return (
    <main
      className={
        phase.kind === "login"
          ? "flex min-h-[calc(100svh-94px)] flex-col items-center justify-center gap-6 bg-background p-6 md:p-10"
          : "auth-page"
      }
    >
      <section
        className={
          phase.kind === "login"
            ? "flex w-full max-w-sm flex-col gap-6"
            : "auth-form"
        }
        aria-labelledby="auth-title"
      >
        {phase.kind !== "login" && (
          <div className="auth-symbol">
            {phase.kind === "key" || phase.kind === "recover" ? (
              <KeyRound size={24} />
            ) : (
              <LockKeyhole size={24} />
            )}
          </div>
        )}
        <div
          className={
            phase.kind === "login" ? "grid gap-2 text-center" : undefined
          }
        >
          <h1 id="auth-title">{titles[phase.kind]}</h1>
          <p
            className={
              phase.kind === "login"
                ? "text-sm text-muted-foreground"
                : "auth-description"
            }
          >
            {descriptions[phase.kind]}
          </p>
        </div>
        {phase.kind === "locked" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void app.run(
                (current) =>
                  app.service.unlock(password, app.scenario, current),
                (data) => app.openVault(data, phase.email),
              );
            }}
          >
            <div className="account-label">
              <span className="avatar">L</span>
              <span>{phase.email}</span>
              <button
                className="text-button"
                type="button"
                onClick={() => go("login")}
              >
                切换
              </button>
            </div>
            <PasswordField
              label="主密码"
              value={password}
              onChange={setPassword}
            />
            <button
              type="submit"
              className="button primary full"
              disabled={app.busy}
            >
              {app.busy ? "解锁中…" : "解锁密码库"}
              <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="text-button centered"
              onClick={() => {
                app.setNotice("");
                app.showAuth({
                  kind: "verify",
                  email: phase.email,
                  purpose: "recover",
                });
              }}
            >
              忘记主密码？
            </button>
            <div className="demo-hint">
              演示主密码 <code>{DEMO_MASTER}</code>
              <br />
              恢复密钥 <code>{DEMO_RECOVERY}</code>
            </div>
            <button
              type="button"
              className="text-button centered"
              onClick={() => go("login")}
            >
              体验首次创建
            </button>
          </form>
        ) : null}
        {phase.kind === "login" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (app.deleted.current) {
                app.setNotice("演示账户已删除，请重置演示后重新体验。");
                return;
              }
              if (
                !["lin@example.com", "new@example.com"].includes(
                  email.trim().toLowerCase(),
                )
              ) {
                app.setNotice("此邮箱不在演示白名单中，请使用下方示例邮箱。");
                return;
              }
              if (app.scenario === "rate-limit") {
                app.setNotice("请求过于频繁，请切回正常体验后重试。");
                return;
              }
              app.setNotice("");
              setOtp("");
              app.showAuth({
                kind: "verify",
                email: email.trim().toLowerCase(),
                purpose: "login",
              });
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="demo-email">邮箱地址</FieldLabel>
                <Input
                  id="demo-email"
                  type="email"
                  autoComplete="off"
                  value={email}
                  required
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
              <Button type="submit">发送演示验证码</Button>
            </FieldGroup>
            <div className="demo-hint">
              已有账户{" "}
              <button
                type="button"
                className="text-button"
                onClick={() => setEmail("lin@example.com")}
              >
                lin@example.com
              </button>
              <br />
              首次创建{" "}
              <button
                type="button"
                className="text-button"
                onClick={() => setEmail("new@example.com")}
              >
                new@example.com
              </button>
            </div>
          </form>
        ) : null}
        {phase.kind === "verify" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (app.scenario === "expired-otp") {
                app.setNotice("验证码已过期。切回正常体验后重新发送。");
                return;
              }
              if (app.scenario === "rate-limit") {
                app.setNotice("请求受限，请稍后重试。");
                return;
              }
              if (otp !== DEMO_OTP) {
                app.setNotice("验证码不正确，请重试。");
                return;
              }
              app.setNotice("");
              setPassword("");
              setConfirm("");
              if (phase.purpose === "recover")
                app.showAuth({ kind: "recover", email: phase.email });
              else if (
                phase.email === "new@example.com" &&
                app.vaultEmail.current !== phase.email
              )
                app.showAuth({ kind: "setup", email: phase.email });
              else if (app.vaultEmail.current !== phase.email) app.reset();
              else app.showAuth({ kind: "locked", email: phase.email });
            }}
          >
            <label className="field">
              邮箱验证码
              <input
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={otp}
                onChange={(event) => setOtp(event.target.value)}
                required
              />
            </label>
            <div className="demo-hint">
              演示验证码 <code>{DEMO_OTP}</code>，不会发送真实邮件。
            </div>
            <button type="submit" className="button primary full">
              验证邮箱
            </button>
            <button
              className="text-button centered"
              type="button"
              onClick={() => {
                if (app.scenario === "rate-limit")
                  app.setNotice("重新发送受限，请稍后再试。");
                else {
                  setOtp("");
                  app.setNotice(
                    "已重新模拟发送验证码，请切回正常体验后输入 123456。",
                  );
                }
              }}
            >
              重新发送验证码
            </button>
            <button
              type="button"
              className="text-button centered"
              onClick={() => go("login")}
            >
              返回登录
            </button>
          </form>
        ) : null}
        {phase.kind === "setup" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (password !== confirm) {
                app.setNotice("两次主密码不一致。");
                return;
              }
              void app.run(
                (current) => app.service.setup(password, current),
                (key) => {
                  app.vaultEmail.current = phase.email;
                  setPassword("");
                  setConfirm("");
                  setSaved(false);
                  app.showAuth({ kind: "key", email: phase.email, key });
                },
              );
            }}
          >
            <PasswordField
              label="设置主密码"
              value={password}
              onChange={setPassword}
              minLength={8}
            />
            <PasswordField
              label="确认主密码"
              value={confirm}
              onChange={setConfirm}
              minLength={8}
            />
            <button
              type="submit"
              className="button primary full"
              disabled={app.busy}
            >
              创建演示密码库
            </button>
          </form>
        ) : null}
        {phase.kind === "key" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!saved) return;
              app.showAuth({ kind: "locked", email: phase.email });
              app.setNotice("演示库已创建，请使用刚设置的主密码解锁。");
            }}
          >
            <div className="recovery-code">{phase.key}</div>
            <label className="check-field">
              <input
                type="checkbox"
                checked={saved}
                onChange={(event) => setSaved(event.target.checked)}
                required
              />
              我已保存恢复密钥
            </label>
            <button
              type="submit"
              className="button primary full"
              disabled={!saved}
            >
              确认并前往解锁
            </button>
          </form>
        ) : null}
        {phase.kind === "recover" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (password !== confirm) {
                app.setNotice("两次新主密码不一致。");
                return;
              }
              void app.run(
                (current) =>
                  app.service.recover(
                    recovery,
                    password,
                    app.scenario,
                    current,
                  ),
                () => {
                  setRecovery("");
                  setPassword("");
                  setConfirm("");
                  app.showAuth({ kind: "locked", email: phase.email });
                  app.setNotice("主密码已重设，原密码库已保留。请重新解锁。");
                },
              );
            }}
          >
            <label className="field">
              恢复密钥
              <input
                value={recovery}
                autoComplete="off"
                required
                onChange={(event) => setRecovery(event.target.value)}
              />
            </label>
            <PasswordField
              label="新主密码"
              value={password}
              onChange={setPassword}
              minLength={8}
            />
            <PasswordField
              label="确认新主密码"
              value={confirm}
              onChange={setConfirm}
              minLength={8}
            />
            <button
              type="submit"
              className="button primary full"
              disabled={app.busy}
            >
              恢复并重设主密码
            </button>
            <button
              type="button"
              className="text-button centered"
              onClick={() => go("locked")}
            >
              返回解锁
            </button>
          </form>
        ) : null}
      </section>
      <footer className="auth-footer">
        仅为体验原型。认证、加密与同步均为模拟。
      </footer>
    </main>
  );
}
