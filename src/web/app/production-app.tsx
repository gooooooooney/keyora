import { LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  authenticate,
  getAccountSession,
  getSiteKey,
} from "../../adapters/http/auth/client";
import { Turnstile } from "../features/auth/turnstile";

type AccountState =
  | { kind: "checking" }
  | { kind: "login" }
  | { kind: "verify"; email: string }
  | { kind: "locked"; email: string }
  | { kind: "unavailable" };
export function App() {
  const [state, setState] = useState<AccountState>({ kind: "checking" });
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [token, setToken] = useState("");
  const [challenge, setChallenge] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const onToken = useCallback((value: string) => setToken(value), []);
  const checkSession = useCallback(async () => {
    try {
      const account = await getAccountSession();
      setState(
        account
          ? { kind: "locked", email: account.user.email }
          : { kind: "login" },
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "服务暂不可用。");
      setState({ kind: "unavailable" });
    }
  }, []);
  useEffect(() => {
    void checkSession();
    void getSiteKey()
      .then(setSiteKey)
      .catch(() => setError("无法加载安全验证，请刷新重试。"));
  }, [checkSession]);
  useEffect(() => {
    if (state.kind !== "locked") return;
    const refresh = () => {
      void checkSession();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [checkSession, state.kind]);
  async function submit() {
    setBusy(true);
    setError("");
    try {
      if (state.kind === "login") {
        const address = email.trim().toLowerCase();
        await authenticate(
          "email-otp/send-verification-otp",
          { email: address, type: "sign-in" },
          token,
        );
        setState({ kind: "verify", email: address });
      } else if (state.kind === "verify") {
        await authenticate(
          "sign-in/email-otp",
          { email: state.email, otp },
          token,
        );
        setOtp("");
        await checkSession();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "登录失败，请重试。");
    } finally {
      setBusy(false);
      setToken("");
      setChallenge((value) => value + 1);
    }
  }
  async function logout(all: boolean) {
    setBusy(true);
    setError("");
    try {
      await authenticate(all ? "revoke-sessions" : "sign-out", {});
      setState({ kind: "login" });
      setOtp("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "退出失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  const locked = state.kind === "locked";
  return (
    <main className="auth-page production-auth">
      <section className="auth-form" aria-labelledby="auth-title">
        <div className="auth-symbol">
          <LockKeyhole size={24} aria-hidden="true" />
        </div>
        <h1 id="auth-title">
          {locked
            ? "密码库已锁定"
            : state.kind === "verify"
              ? "验证你的邮箱"
              : "登录 Keyora"}
        </h1>
        <p className="auth-description">
          {locked
            ? "邮箱验证已完成。密码库仍保持锁定，真实密码库将在后续阶段开放。"
            : state.kind === "verify"
              ? `验证码已发送至 ${state.email}，5 分钟内有效。`
              : "仅限受邀邮箱。邮箱登录不会解锁密码库。"}
        </p>
        {state.kind === "checking" ? (
          <p role="status">正在检查登录状态…</p>
        ) : locked ? (
          <>
            <p className="account-label">{state.email}</p>
            <button
              className="button secondary full"
              type="button"
              disabled={busy}
              onClick={() => void logout(false)}
            >
              退出此设备
            </button>
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => void logout(true)}
            >
              退出所有设备
            </button>
          </>
        ) : state.kind === "unavailable" ? (
          <button
            type="button"
            className="button primary full"
            onClick={() => void checkSession()}
          >
            重新检查登录状态
          </button>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {state.kind === "login" ? (
              <label className="field">
                邮箱
                <input
                  autoComplete="email"
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={busy}
                />
              </label>
            ) : (
              <label className="field">
                邮箱验证码
                <input
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(event) => setOtp(event.target.value)}
                  disabled={busy}
                />
              </label>
            )}
            {siteKey ? (
              <Turnstile key={challenge} siteKey={siteKey} onToken={onToken} />
            ) : (
              <p role="status">登录服务尚未配置完成。</p>
            )}
            <button
              className="button primary full"
              type="submit"
              disabled={busy || !token}
            >
              {busy
                ? "请稍候…"
                : state.kind === "login"
                  ? "发送验证码"
                  : "验证并登录"}
            </button>
            {state.kind === "verify" && (
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  setState({ kind: "login" });
                  setOtp("");
                  setError("");
                }}
              >
                更换邮箱或重新发送
              </button>
            )}
          </form>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <p className="auth-footer">Keyora · 受邀个人密码库</p>
      </section>
    </main>
  );
}
