import { useState } from "react";
import { inviteAccount } from "../../../adapters/http/auth/client";

export function UserInvitations() {
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof inviteAccount>
  > | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await inviteAccount(email));
      setEmail("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "邀请失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="users-title">
      <div className="page-heading">
        <h1 id="users-title">用户管理</h1>
        <p>为受邀用户创建登录账户。</p>
      </div>
      <section className="account-panel" aria-labelledby="invite-title">
        <h2 id="invite-title">邀请用户</h2>
        <p className="auth-description">
          填写邮箱后生成账户与初始密码，请自行交给受邀人。
        </p>
        <form
          className="account-form"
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
            {busy ? "正在创建…" : "生成账户和初始密码"}
          </button>
        </form>
        {result && (
          <div className="invitation-result" role="status">
            <p>已创建 {result.email}</p>
            <p>初始密码仅显示一次，关闭或离开页面后不再提供。</p>
            <label className="field">
              初始密码
              <input
                readOnly
                value={result.initialPassword}
                autoComplete="off"
              />
            </label>
            <button
              className="text-button"
              type="button"
              onClick={() => setResult(null)}
            >
              关闭初始密码
            </button>
          </div>
        )}
      </section>
    </section>
  );
}
