import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { KeyRound, RefreshCw } from "lucide-react";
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
  const [checkingSession, setCheckingSession] = useState(false);
  const [error, setError] = useState("");
  const [deletionNotice, setDeletionNotice] = useState(false);
  const [loginNotice, setLoginNotice] = useState("");
  const [cachedEmail, setCachedEmail] = useState<string | null>(null);
  const revision = useRef(0);
  const activeEmail = useRef("");
  const stateRef = useRef(state);
  stateRef.current = state;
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
    setCheckingSession(true);
    if (
      stateRef.current.kind === "offline" ||
      stateRef.current.kind === "unavailable"
    ) {
      setError("");
    }
    try {
      const account = await getAccountSession();
      if (request === revision.current) {
        const previousEmail = activeEmail.current;
        if (previousEmail && previousEmail !== account?.user.email)
          window.dispatchEvent(new Event("keyora-vault-lock"));
        if (!account && previousEmail && stateRef.current.kind === "offline") {
          // 服务端会话已过期或被撤销：清理本机生物识别凭据与密文快照缓存。
          await clearWebBiometricForAccount(previousEmail);
          await defaultSnapshotCache.clear(previousEmail);
        }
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
        // 离线模式下重试失败不能把用户踢回 unavailable 页：
        // 密码库保持挂载，继续展示本机内容，只提示连接仍未恢复。
        const wasOffline = stateRef.current.kind === "offline";
        setState((previous) =>
          previous.kind === "authenticated" || previous.kind === "offline"
            ? previous
            : { kind: "unavailable" },
        );
        setError(
          wasOffline
            ? "仍无法连接服务器，继续保持离线模式。"
            : "暂时无法核对登录状态，当前编辑已保留。请联网后重试。",
        );
      }
    } finally {
      if (request === revision.current) setCheckingSession(false);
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
      if (previousEmail) await defaultSnapshotCache.clear(previousEmail);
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
  /** 主动退出离线模式：清理本机密文缓存与生物识别凭据，回到登录检查页。 */
  async function exitOfflineMode() {
    const previousEmail = activeEmail.current;
    setBusy(true);
    setError("");
    revision.current++;
    window.dispatchEvent(new Event("keyora-vault-lock"));
    try {
      if (previousEmail) await defaultSnapshotCache.clear(previousEmail);
      await clearWebBiometricForAccount(previousEmail);
      revision.current++;
      activeEmail.current = "";
      setCachedEmail(null);
      setState({ kind: "unavailable" });
      setError("已退出离线模式。本机密文快照已清理，联网后请重新登录。");
    } catch {
      setError("退出离线模式失败，请稍后重试。");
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
  // offline 与 authenticated 共用同一棵外层布局树：离线中点击“重试连接”
  // 成功后，VaultSurface（同 key）保持挂载，不卸载、不丢失解锁状态。
  if (state.kind === "offline" || state.kind === "authenticated") {
    const offline = state.kind === "offline";
    const email = offline ? state.email : state.account.user.email;
    const isSuperadmin = !offline && state.account.user.role === "superadmin";
    const onVault =
      offline ||
      location.pathname === "/vault" ||
      location.pathname.startsWith("/vault/");
    const adminElement = isSuperadmin ? (
      <Suspense fallback={<LoadingState label="正在加载管理后台…" />}>
        <AdminShell currentEmail={state.account.user.email} />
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
            <span>{email}</span>
            {offline ? (
              <span className="account-role">离线模式</span>
            ) : (
              isSuperadmin && <span className="account-role">超级管理员</span>
            )}
          </div>
          <div className="button-row">
            {offline ? (
              <>
                <button
                  className="text-button"
                  type="button"
                  disabled={busy || checkingSession}
                  aria-busy={checkingSession}
                  onClick={() => void checkSession()}
                >
                  <RefreshCw
                    size={14}
                    aria-hidden="true"
                    className={
                      checkingSession ? "motion-safe:animate-spin" : undefined
                    }
                  />
                  {checkingSession ? "正在连接…" : "重试连接"}
                </button>
                <button
                  className="text-button"
                  type="button"
                  disabled={busy}
                  onClick={() => void exitOfflineMode()}
                >
                  退出离线模式
                </button>
              </>
            ) : (
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => void logout(false)}
              >
                退出此设备
              </button>
            )}
          </div>
        </header>
        <nav className="account-nav" aria-label="主导航">
          <NavLink to="/vault">密码库</NavLink>
          {!offline && <NavLink to="/account/security">账户安全</NavLink>}
          {!offline && isSuperadmin && <NavLink to="/admin">管理后台</NavLink>}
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
              <VaultSurface
                key={email}
                email={email}
                offlineMode={offline}
                onOnlineRecovered={
                  offline ? () => void checkSession() : undefined
                }
              />
            </Suspense>
          </div>
          {!offline && (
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
                      email={state.account.user.email}
                      emailVerified={state.account.user.emailVerified}
                      onSessionChanged={checkSession}
                    />
                    <AccountSecurity
                      email={state.account.user.email}
                      onSessionChanged={checkSession}
                    />
                    <AutoLockSetting />
                    <BiometricUnlockSetting email={state.account.user.email} />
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
          )}
        </main>
      </div>
    );
  }
  // 剩余状态只会是 login / unavailable（checking 与 online/offline 已提前返回）。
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
                  disabled={checkingSession}
                  aria-busy={checkingSession}
                  onClick={() => void checkSession()}
                >
                  <RefreshCw
                    className={
                      checkingSession
                        ? "size-4 motion-safe:animate-spin"
                        : "size-4"
                    }
                    aria-hidden="true"
                  />
                  {checkingSession ? "正在检查连接…" : "重新检查登录状态"}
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
