import {
  FlaskConical,
  KeyRound,
  LockKeyhole,
  Moon,
  RotateCcw,
  Sun,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import {
  createBrowserRouter,
  Link,
  RouterProvider,
  useNavigate,
} from "react-router";
import { SCENARIOS } from "../../adapters/demo/seed";
import { AuthScreen } from "../features/auth";
import { useDemoSession } from "../session/use-demo-session";

const Workspace = lazy(async () => ({
  default: (await import("../features/workspace")).Workspace,
}));

function DemoRoot() {
  const app = useDemoSession();
  const navigate = useNavigate();
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const target = event.target;
      if (
        event.key === "/" &&
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLTextAreaElement) &&
        !(target instanceof HTMLSelectElement)
      ) {
        const search = document.querySelector<HTMLInputElement>(
          'input[aria-label="搜索账号"]',
        );
        if (search) {
          event.preventDefault();
          search.focus();
        }
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  return (
    <div className="app-shell">
      <div className="demo-banner">
        演示环境，请勿输入真实密码
        <span>数据仅在当前页面内存中，刷新会重置</span>
      </div>
      <header className="app-header">
        <Link className="brand" to="/vault" aria-label="Keyora 首页">
          <KeyRound size={21} strokeWidth={2.2} />
          Keyora
        </Link>
        <span className="header-separator">/</span>
        <span className="header-space">个人密码库</span>
        <span className="demo-badge">Demo</span>
        <div className="header-actions">
          <details className="scenario-menu">
            <summary aria-label="演示场景">
              <FlaskConical size={15} />
              <span>演示场景</span>
              {app.scenario !== "normal" ? (
                <span className="scenario-dot" />
              ) : null}
            </summary>
            <div className="scenario-popover">
              <label className="field">
                模拟异常
                <select
                  aria-label="模拟异常"
                  value={app.scenario}
                  onChange={(event) => {
                    const found = SCENARIOS.find(
                      (scenario) => scenario.value === event.target.value,
                    );
                    if (found) {
                      app.setScenario(found.value);
                      app.setNotice("");
                    }
                  }}
                >
                  {SCENARIOS.map((scenario) => (
                    <option key={scenario.value} value={scenario.value}>
                      {scenario.label}
                    </option>
                  ))}
                </select>
              </label>
              <p>可重复体验错误状态。切回正常体验后重试。</p>
              {app.phase.kind === "unlocked" ? (
                <Link
                  className="text-button"
                  to="/device"
                  onClick={(event) =>
                    event.currentTarget
                      .closest("details")
                      ?.removeAttribute("open")
                  }
                >
                  查看模拟设备
                </Link>
              ) : null}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  app.reset();
                  void navigate("/vault");
                }}
              >
                <RotateCcw size={13} />
                重置全部演示数据
              </button>
            </div>
          </details>
          <button
            type="button"
            className="icon-button"
            aria-label={app.theme === "light" ? "切换深色主题" : "切换浅色主题"}
            onClick={() =>
              app.setTheme(app.theme === "light" ? "dark" : "light")
            }
          >
            {app.theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
          </button>
          {app.phase.kind === "unlocked" ? (
            <button
              type="button"
              className="button secondary small"
              onClick={() => app.lock()}
            >
              <LockKeyhole size={14} />
              锁定
            </button>
          ) : (
            <span className="locked-label">
              <LockKeyhole size={13} />
              已锁定
            </span>
          )}
        </div>
      </header>
      {app.notice ? (
        <div className="notice" role="status">
          <span>{app.notice}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭提示"
            onClick={() => app.setNotice("")}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}
      {app.phase.kind === "unlocked" ? (
        <Suspense fallback={<p role="status">正在加载密码库…</p>}>
          <Workspace app={app} />
        </Suspense>
      ) : (
        <AuthScreen key={app.phase.kind} app={app} />
      )}
    </div>
  );
}
const router = createBrowserRouter([{ path: "*", element: <DemoRoot /> }]);
export function App() {
  return <RouterProvider router={router} />;
}
