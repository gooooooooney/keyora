import { LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  authenticate,
  getAccountSession,
  inviteAccount,
} from "../../adapters/http/auth/client";
import type { AccountSession } from "../../contracts/auth";

type AccountState =
  | { kind: "checking" }
  | { kind: "login" }
  | { kind: "locked"; account: AccountSession }
  | { kind: "unavailable" };
export function App() {
  const [state, setState] = useState<AccountState>({ kind: "checking" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitation, setInvitation] = useState<{
    email: string;
    initialPassword: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const revision = useRef(0);
  const clearSecrets = useCallback(() => {
    setPassword("");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setInvitation(null);
  }, []);
  const checkSession = useCallback(async () => {
    const request = ++revision.current;
    try {
      const account = await getAccountSession();
      if (request !== revision.current) return;
      setState(account ? { kind: "locked", account } : { kind: "login" });
      if (!account) clearSecrets();
    } catch {
      if (request === revision.current) {
        clearSecrets();
        setState({ kind: "unavailable" });
        setError("无法检查登录状态，请稍后重试。");
      }
    }
  }, [clearSecrets]);
  useEffect(() => {
    void checkSession();
    return () => {
      revision.current++;
    };
  }, [checkSession]);
  useEffect(() => {
    if (state.kind !== "locked") return;
    const refresh = () => void checkSession();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [state.kind, checkSession]);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : "请求失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  async function login() {
    await authenticate("sign-in/email", { email, password });
    setPassword("");
    await checkSession();
  }
  async function logout(all: boolean) {
    revision.current++;
    await authenticate(all ? "revoke-sessions" : "sign-out", {});
    clearSecrets();
    setState({ kind: "login" });
  }
  async function changePassword() {
    if (newPassword !== confirmPassword)
      throw new Error("两次输入的新密码不一致。");
    await authenticate("change-password", { currentPassword, newPassword });
    clearSecrets();
    setNotice("登录密码已更新，其他设备的会话已退出。");
    await checkSession();
  }
  async function invite() {
    setInvitation(null);
    const result = await inviteAccount(inviteEmail);
    setInvitation(result);
    setInviteEmail("");
  }
  const locked = state.kind === "locked";
  return (
    <main className="auth-page production-auth">
      <section className="auth-form" aria-labelledby="auth-title">
        <div className="auth-symbol">
          <LockKeyhole size={24} aria-hidden="true" />
        </div>
        <h1 id="auth-title">{locked ? "密码库已锁定" : "登录 Keyora"}</h1>
        <p className="auth-description">
          {locked
            ? "账户已登录。密码库仍保持锁定。登录密码与密码库主密码分别管理。"
            : "仅限管理员邀请的用户。使用邮箱和管理员提供的初始密码登录。"}
        </p>
        {state.kind === "checking" ? (
          <p role="status">正在检查登录状态…</p>
        ) : state.kind === "unavailable" ? (
          <button
            className="button primary full"
            type="button"
            onClick={() => void checkSession()}
          >
            重新检查登录状态
          </button>
        ) : state.kind === "login" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(login);
            }}
          >
            <label className="field">
              邮箱
              <input
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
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
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy}
              />
            </label>
            <button
              type="submit"
              className="button primary full"
              disabled={busy}
            >
              {busy ? "正在登录…" : "登录"}
            </button>
          </form>
        ) : (
          <>
            <p className="account-label">
              {state.account.user.email}
              {state.account.user.role === "superadmin" && (
                <span>超级管理员</span>
              )}
            </p>
            <section
              className="account-section"
              aria-labelledby="password-title"
            >
              <h2 id="password-title">修改登录密码</h2>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(changePassword);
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
                    onChange={(event) => setCurrentPassword(event.target.value)}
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
                    onChange={(event) => setNewPassword(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className="field">
                  确认新登录密码
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <p className="auth-description">
                  新密码至少 12 个字符。修改后其他设备会退出。
                </p>
                <button
                  type="submit"
                  className="button secondary full"
                  disabled={busy}
                >
                  更新登录密码
                </button>
              </form>
            </section>
            {state.account.user.role === "superadmin" && (
              <section
                className="account-section"
                aria-labelledby="invite-title"
              >
                <h2 id="invite-title">邀请用户</h2>
                <p className="auth-description">
                  填写邮箱后生成账户与初始密码。请自行将登录信息交给受邀人，无需发送验证邮件。
                </p>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(invite);
                  }}
                >
                  <label className="field">
                    受邀用户邮箱
                    <input
                      type="email"
                      autoComplete="off"
                      required
                      maxLength={254}
                      value={inviteEmail}
                      onChange={(event) => setInviteEmail(event.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <button
                    type="submit"
                    className="button primary full"
                    disabled={busy}
                  >
                    生成账户和初始密码
                  </button>
                </form>
                {invitation && (
                  <div className="invitation-result" role="status">
                    <p>已创建 {invitation.email}</p>
                    <p>初始密码仅在本次生成后显示。关闭或刷新后不再提供。</p>
                    <label className="field">
                      初始密码
                      <input
                        readOnly
                        value={invitation.initialPassword}
                        autoComplete="off"
                      />
                    </label>
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => setInvitation(null)}
                    >
                      关闭初始密码
                    </button>
                  </div>
                )}
              </section>
            )}
            <div className="account-section">
              <button
                className="button secondary full"
                type="button"
                disabled={busy}
                onClick={() => void run(() => logout(false))}
              >
                退出此设备
              </button>
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => void run(() => logout(true))}
              >
                退出所有设备
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <p className="auth-footer">Keyora · 邀请制个人密码库</p>
      </section>
    </main>
  );
}
