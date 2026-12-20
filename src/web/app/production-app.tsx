import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  createBrowserRouter,
  matchPath,
  Navigate,
  NavLink,
  Route,
  RouterProvider,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import {
  authenticate,
  getAccountSession,
} from "../../adapters/http/auth/client";
import type { AccountSession } from "../../contracts/auth";
import { AutoLockSetting } from "../features/auth/auto-lock";
import { BiometricUnlockSetting } from "../features/auth/biometric-setting";
import { EmailVerificationCard } from "../features/auth/email-verification";
import { AccountLogin } from "../features/auth/login";
import { AccountSecurity } from "../features/auth/security";

import { clearWebBiometricForAccount } from "../session/biometrics";
import { useVaultPreferences } from "../session/preferences";
import { defaultSnapshotCache } from "../session/snapshot-cache";
import { Button } from "../ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { LoadingState } from "../ui/loading-state";

const VaultSurface = lazy(async () => ({
  default: (await import("../features/vault/workspace")).VaultSurface,
}));

const AdminShell = lazy(async () => ({
  default: (await import("../features/admin/admin-shell")).AdminShell,
}));

/** 普通用户访问 /admin 时的占位视图：不暴露管理后台的存在，也不自动跳转。 */
function NotFoundView() {
  return (
    <section
      className="management-page mx-auto flex w-full max-w-md flex-col items-center gap-3 py-16 text-center"
      aria-labelledby="not-found-title"
    >
      <p
        className="text-6xl font-semibold text-muted-foreground"
        aria-hidden="true"
      >
        404
      </p>
      <h1 id="not-found-title" className="text-lg font-medium">
        页面不存在
      </h1>
      <p className="text-sm text-muted-foreground">
        你访问的页面不存在或已被移动。
      </p>
      <NavLink className="button secondary" to="/vault">
        返回密码库
      </NavLink>
    </section>
  );
}

type AccountState =
  | { kind: "checking" }
  | { kind: "login" }
  | { kind: "authenticated"; account: AccountSession }
  | { kind: "offline"; email: string }
  | { kind: "unavailable" };
function AccountApp() {
  const [state, setState] = useState<AccountState>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deletionNotice, setDeletionNotice] = useState(false);
  const [loginNotice, setLoginNotice] = useState("");
  const [cachedEmail, setCachedEmail] = useState<string | null>(null);
  const revision = useRef(0);
  const activeEmail = useRef("");
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useVaultPreferences((state) => state.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("keyora-theme", theme);
  }, [theme]);
  useEffect(() => {
    const show = (event: Event) =>
      setLoginNotice(
        typeof (event as CustomEvent<string>).detail === "string"
          ? (event as CustomEvent<string>).detail
          : "",
      );
    window.addEventListener("keyora-login-notice", show);
    return () => window.removeEventListener("keyora-login-notice", show);
  }, []);
  const checkSession = useCallback(async () => {
    const request = ++revision.current;
    try {
      const account = await getAccountSession();
      if (request === revision.current) {
        if (activeEmail.current && activeEmail.current !== account?.user.email)
          window.dispatchEvent(new Event("keyora-vault-lock"));
        activeEmail.current = account?.user.email ?? "";
        setCachedEmail(null);
        setState(
          account ? { kind: "authenticated", account } : { kind: "login" },
        );
        setError("");
      }
    } catch {
      if (request === revision.current) {
        void defaultSnapshotCache.readLastEmail().then((email) => {
          if (request === revision.current) setCachedEmail(email);
        });
        setState((previous) =>
          previous.kind === "authenticated"
            ? previous
            : { kind: "unavailable" },
        );
        setError("暂时无法核对登录状态，当前编辑已保留。请联网后重试。");
      }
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
    const deleted = () => {
      setDeletionNotice(true);
      void checkSession();
    };
    window.addEventListener("keyora-account-deleted", deleted);
    window.addEventListener("focus", refresh);
    window.addEventListener("keyora-account-expired", refresh);
    return () => {
      window.removeEventListener("keyora-account-deleted", deleted);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("keyora-account-expired", refresh);
    };
  }, [state.kind, checkSession]);
  async function logout(all: boolean) {
    const previousEmail = activeEmail.current;
    setBusy(true);
    setError("");
    revision.current++;
    window.dispatchEvent(new Event("keyora-vault-lock"));
    try {
      await clearWebBiometricForAccount(previousEmail);
      if (previousEmail) void defaultSnapshotCache.clear(previousEmail);
      await authenticate(all ? "revoke-sessions" : "sign-out", {});
      revision.current++;
      activeEmail.current = "";
      setState({ kind: "login" });
      navigate("/vault", { replace: true });
    } catch {
      setError("退出失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }
  if (state.kind === "checking")
    return (
      <main className="grid min-h-svh place-items-center bg-background">
        <LoadingState label="正在检查登录状态…" />
      </main>
    );
  if (state.kind === "offline")
    return (
      <div className="account-app">
        <header className="account-header">
          <NavLink className="brand" to="/vault" aria-label="Keyora 首页">
            <KeyRound size={21} aria-hidden="true" />
            Keyora
          </NavLink>
          <div className="account-identity">
            <span>{state.email}</span>
            <span className="account-role">离线模式</span>
          </div>
          <button
            className="text-button"
            type="button"
            disabled={busy}
            onClick={() => void checkSession()}
          >
            重试连接
          </button>
        </header>
        <nav className="account-nav" aria-label="主导航">
          <NavLink to="/vault">密码库</NavLink>
        </nav>
        <main className="account-content has-vault">
          <div hidden={false}>
            <Suspense fallback={<LoadingState label="正在加载密码库…" />}>
              <VaultSurface key={state.email} email={state.email} />
            </Suspense>
          </div>
        </main>
      </div>
    );
  if (state.kind !== "authenticated")
    return (
      <main className="flex min-h-svh items-center justify-center bg-background p-6 md:p-10">
        <section className="w-full max-w-sm" aria-labelledby="auth-title">
          {state.kind === "login" ? (
            <AccountLogin
              notice={
                <>
                  {loginNotice && (
                    <p className="text-sm text-muted-foreground" role="status">
                      {loginNotice}
                    </p>
                  )}
                  {deletionNotice && (
                    <p className="text-sm text-muted-foreground" role="status">
                      账户已停用，所有设备已退出。在线数据清理已启动。
                    </p>
                  )}
                </>
              }
              onLogin={async () => {
                setDeletionNotice(false);
                setLoginNotice("");
                await checkSession();
                if (!matchPath("/admin/*", location.pathname)) {
                  navigate("/vault", { replace: true });
                }
              }}
            />
          ) : (
            <Card className="border-solid">
              <CardHeader>
                <CardTitle id="auth-title" role="heading" aria-level={1}>
                  Keyora
                </CardTitle>
                <CardDescription role="alert">
                  无法检查登录状态，请稍后重试。
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="button-row">
                  <Button
                    className="w-full"
                    onClick={() => void checkSession()}
                  >
                    重新检查登录状态
                  </Button>
                </div>
                {cachedEmail && (
                  <>
                    <div className="button-row">
                      <Button
                        className="w-full"
                        variant="secondary"
                        onClick={() => {
                          setDeletionNotice(false);
                          setLoginNotice("");
                          activeEmail.current = cachedEmail;
                          setState({ kind: "offline", email: cachedEmail });
                          navigate("/vault", { replace: true });
                        }}
                      >
                        离线解锁密码库（{cachedEmail}）
                      </Button>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      使用上次同步的本机密文快照。解锁仍需主密码，联网后才能保存修改。
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </section>
      </main>
    );
  const { account } = state;
  const onVault =
    location.pathname === "/vault" || location.pathname.startsWith("/vault/");
  const isSuperadmin = account.user.role === "superadmin";
  const adminElement = isSuperadmin ? (
    <Suspense fallback={<LoadingState label="正在加载管理后台…" />}>
      <AdminShell currentEmail={account.user.email} />
    </Suspense>
  ) : (
    <NotFoundView />
  );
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
          <NavLink to="/admin">管理后台</NavLink>
        )}
      </nav>
      <main
        className={onVault ? "account-content has-vault" : "account-content"}
      >
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div hidden={!onVault}>
          <Suspense fallback={<LoadingState label="正在加载密码库…" />}>
            <VaultSurface key={account.user.email} email={account.user.email} />
          </Suspense>
        </div>
        <Routes>
          <Route path="/vault/*" element={null} />
          <Route
            path="/account/security"
            element={
              <section
                className="management-page mx-auto flex w-full max-w-xl flex-col gap-6"
                aria-labelledby="security-title"
              >
                <h1 id="security-title">账户安全</h1>
                <EmailVerificationCard
                  email={account.user.email}
                  emailVerified={account.user.emailVerified}
                  onSessionChanged={checkSession}
                />
                <AccountSecurity
                  email={account.user.email}
                  onSessionChanged={checkSession}
                />
                <AutoLockSetting />
                <BiometricUnlockSetting email={account.user.email} />
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h2>登录设备</h2>
                    </CardTitle>
                    <CardDescription>
                      退出所有设备后，其他设备需要重新登录。
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={busy}
                      onClick={() => void logout(true)}
                    >
                      退出所有设备
                    </button>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h2>删除账户</h2>
                    </CardTitle>
                    <CardDescription>
                      前往密码库，解锁后即可永久删除账户。尚未创建密码库的账户可以直接删除。
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <NavLink className="button secondary" to="/vault">
                      前往密码库
                    </NavLink>
                  </CardContent>
                </Card>
              </section>
            }
          />
          <Route path="/admin" element={adminElement} />
          <Route path="/admin/*" element={adminElement} />
          <Route path="*" element={<Navigate to="/vault" replace />} />
        </Routes>
      </main>
    </div>
  );
}
const router = createBrowserRouter([{ path: "*", element: <AccountApp /> }]);
export function App() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
