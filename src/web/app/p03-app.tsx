import { Check, KeyRound, LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { P03Check, P03Report } from "../features/p03-messages";
import "./p03.css";

function initialToken() {
  const supplied = new URLSearchParams(location.hash.slice(1)).get("access");
  return supplied ?? sessionStorage.getItem("keyora-p03-access") ?? "";
}

export function App() {
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const [token, setToken] = useState(initialToken);
  const [checks, setChecks] = useState<P03Check[]>([]);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<P03Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const receiveAccess = () => {
      const access = new URLSearchParams(location.hash.slice(1)).get("access");
      if (!access) return;
      sessionStorage.setItem("keyora-p03-access", access);
      setToken(access);
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    };
    receiveAccess();
    window.addEventListener("hashchange", receiveAccess);
    return () => window.removeEventListener("hashchange", receiveAccess);
  }, []);
  const failures = checks.filter((check) => check.status === "failed").length;
  async function run() {
    if (running) return;
    sessionStorage.setItem("keyora-p03-access", token.trim());
    setRunning(true);
    setError("");
    setReport(null);
    setChecks([]);
    const current = new AbortController();
    controller.current = current;
    try {
      const { runP03Worker } = await import("../features/p03-runner");
      setReport(await runP03Worker(token.trim(), setChecks, current.signal));
    } catch (error) {
      setChecks((previous) =>
        previous.map((check) =>
          check.status === "running"
            ? { ...check, status: "failed", detail: "测试已停止，可重新运行。" }
            : check,
        ),
      );
      setError(
        error instanceof Error ? error.message : "无法开始测试，请刷新后重试",
      );
    } finally {
      setRunning(false);
    }
  }
  function download() {
    if (!report) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "keyora-p03-device-report.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <main className="p03-page">
      <header className="p03-header">
        <a href="/" aria-label="Keyora 首页">
          <KeyRound size={20} aria-hidden="true" />
          <strong>Keyora</strong>
        </a>
        <span>独立测试环境</span>
      </header>
      <section className="p03-intro">
        <h1>在这台手机上测试</h1>
        <p>
          验证真实加密、备份与 Cloudflare D1
          读写。所有记录自动生成，无需输入密码或个人资料。
        </p>
        <p className="p03-note">
          这不是正式密码库。正式登录和个人密码管理尚未开放。
        </p>
      </section>
      <section className="p03-controls" aria-label="测试控制">
        <details>
          <summary>测试访问码</summary>
          <label htmlFor="p03-token">仅填写专用测试访问码</label>
          <input
            id="p03-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            disabled={running}
          />
        </details>
        <div className="p03-actions">
          <button
            className="button primary"
            type="button"
            disabled={running || !token.trim()}
            onClick={run}
          >
            {running ? (
              <LoaderCircle className="p03-spin" size={16} aria-hidden="true" />
            ) : null}
            {running
              ? "正在测试，请保持页面打开"
              : report
                ? "重新运行测试"
                : "开始真实环境测试"}
          </button>
          {report ? (
            <button
              className="button secondary"
              type="button"
              onClick={download}
            >
              下载设备测试报告
            </button>
          ) : null}
          {running ? (
            <button
              className="button secondary"
              type="button"
              onClick={() => controller.current?.abort()}
            >
              取消测试
            </button>
          ) : null}
        </div>
        {!token.trim() ? (
          <p className="p03-note">
            请使用包含访问码的专用链接，或在上方填写测试访问码。
          </p>
        ) : null}
        <p className="p03-note">
          测试会执行 64 MiB
          密钥派生。首次加载可能需要稍等片刻，期间不要切换应用。
        </p>
      </section>
      <section className="p03-results" aria-live="polite" aria-busy={running}>
        <h2>
          {running
            ? "测试进行中"
            : report
              ? failures
                ? `测试结束，${failures} 项需要检查`
                : "这台设备的全部测试通过"
              : "准备检查这些项目"}
        </h2>
        {checks.length ? (
          <ol>
            {checks.map((check) => (
              <li key={check.name} data-status={check.status}>
                <span
                  role="img"
                  className="p03-status"
                  aria-label={
                    check.status === "passed"
                      ? "通过"
                      : check.status === "failed"
                        ? "失败"
                        : "进行中"
                  }
                >
                  {check.status === "passed" ? (
                    <Check size={18} aria-hidden="true" />
                  ) : check.status === "failed" ? (
                    <X size={18} aria-hidden="true" />
                  ) : (
                    <LoaderCircle
                      className="p03-spin"
                      size={18}
                      aria-hidden="true"
                    />
                  )}
                </span>
                <div>
                  <h3>{check.name}</h3>
                  <p>{check.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <ul className="p03-preview">
            <li>正确口令解锁，错误口令拒绝</li>
            <li>恢复密钥解锁与篡改拒绝</li>
            <li>加密备份导出与恢复，错误口令和损坏备份拒绝</li>
            <li>远程密文写入、读取与请求重试</li>
            <li>同一旧版本的并发冲突处理</li>
            <li>100 条恢复、暂存隔离与旧代次拒写</li>
            <li>冻结后并发编辑使恢复提交失败</li>
            <li>分组上传失败完整回滚并可重试</li>
          </ul>
        )}
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
      </section>
      <footer className="p03-footer">
        结果属于当前设备的单次兼容性测试，不能替代独立安全审查。下载的报告包含设备浏览器信息和各项结果，不包含访问码。
      </footer>
    </main>
  );
}
