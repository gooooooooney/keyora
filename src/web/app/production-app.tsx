import { KeyRound, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  NavLink,
  Route,
  Routes,
  useNavigate,
} from "react-router";
import {
  authenticate,
  getAccountSession,
} from "../../adapters/http/auth/client";
import type { AccountSession } from "../../contracts/auth";
import { UserInvitations } from "../features/auth/invitations";
import { AccountLogin } from "../features/auth/login";
import { AccountSecurity } from "../features/auth/security";

type AccountState =
  | { kind: "checking" }
  | { kind: "login" }
  | { kind: "authenticated"; account: AccountSession }
  | { kind: "unavailable" };
function AccountApp() {
  const [state, setState] = useState<AccountState>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const navigate = useNavigate();
  const checkSession = useCallback(async () => {
    const request = ++revision.current;
    try {
      const account = await getAccountSession();
      if (request === revision.current)
        setState(
          account ? { kind: "authenticated", account } : { kind: "login" },
        );
    } catch {
      if (request === revision.current) setState({ kind: "unavailable" });
    }
  }, []);
  useEffect(() => {
    void checkSession();
    return () => {
      revision.current++;
    };
  }, [checkSession]);
  useEffect(() => {
    if (state.kind !== "authenticated") return;
    const refresh = () => void checkSession();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [state.kind, checkSession]);
  async function logout(all: boolean) {
    setBusy(true);
    setError("");
    revision.current++;
    try {
      await authenticate(all ? "revoke-sessions" : "sign-out", {});
      setState({ kind: "login" });
      navigate("/vault", { replace: true });
    } catch {
      setError("退出失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }
  if (state.kind !== "authenticated")
    return (
      <main className="auth-page production-auth">
        <section className="auth-form" aria-labelledby="auth-title">
          <div className="auth-symbol">
            <LockKeyhole size={24} aria-hidden="true" />
          </div>
          {state.kind === "login" ? (
            <AccountLogin
              onLogin={async () => {
                await checkSession();
                navigate("/vault", { replace: true });
              }}
            />
          ) : (
            <>
              <h1 id="auth-title">Keyora</h1>
              {state.kind === "checking" ? (
                <p role="status">正在检查登录状态…</p>
              ) : (
                <>
                  <p role="alert">无法检查登录状态，请稍后重试。</p>
                  <button
                    className="button primary full"
                    type="button"
                    onClick={() => void checkSession()}
                  >
                    重新检查登录状态
                  </button>
                </>
              )}
            </>
          )}
        </section>
      </main>
    );
  const { account } = state;
  return (
    <div className="account-app">
      <header className="account-header">
        <NavLink className="brand" to="/vault" aria-label="Keyora 首页">
          <KeyRound size={21} aria-hidden="true" />
          Keyora
        </NavLink>
        <div className="account-identity">
          <span>{account.user.email}</span>
          {account.user.role === "superadmin" && (
            <span className="account-role">超级管理员</span>
          )}
        </div>
        <button
          className="text-button"
          type="button"
          disabled={busy}
          onClick={() => void logout(false)}
        >
          退出此设备
        </button>
      </header>
      <nav className="account-nav" aria-label="主导航">
        <NavLink to="/vault">密码库</NavLink>
        <NavLink to="/account/security">账户安全</NavLink>
        {account.user.role === "superadmin" && (
          <NavLink to="/admin/users">用户管理</NavLink>
        )}
      </nav>
      <main className="account-content">
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Routes>
          <Route
            path="/vault"
            element={
              <section aria-labelledby="vault-title">
                <div className="page-heading">
                  <h1 id="vault-title">密码库</h1>
                  <p>密码库保持锁定，账户功能可以正常使用。</p>
                </div>
                <section
                  className="vault-locked"
                  aria-labelledby="locked-title"
                >
                  <LockKeyhole size={28} aria-hidden="true" />
                  <h2 id="locked-title">密码库已锁定</h2>
                  <p>
                    账户已登录。密码库功能正在准备中，暂不能创建或存储记录。
                  </p>
                  <p>可通过账户安全管理登录密码和设备。</p>
                </section>
              </section>
            }
          />
          <Route
            path="/account/security"
            element={
              <>
                <AccountSecurity onSessionChanged={checkSession} />
                <section
                  className="account-panel account-sessions"
                  aria-labelledby="sessions-title"
                >
                  <h2 id="sessions-title">登录设备</h2>
                  <p className="auth-description">
                    退出所有设备后，其他设备需要重新登录。
                  </p>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void logout(true)}
                  >
                    退出所有设备
                  </button>
                </section>
              </>
            }
          />
          <Route
            path="/admin/users"
            element={
              account.user.role === "superadmin" ? (
                <UserInvitations />
              ) : (
                <Navigate to="/vault" replace />
              )
            }
          />
          <Route path="*" element={<Navigate to="/vault" replace />} />
        </Routes>
      </main>
    </div>
  );
}
export function App() {
  return (
    <BrowserRouter>
      <AccountApp />
    </BrowserRouter>
  );
}
