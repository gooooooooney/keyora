import { useCallback, useEffect, useRef, useState } from "react";
import type { Scenario } from "../../adapters/demo/seed";
import {
  createDemoService,
  type StillCurrent,
} from "../../adapters/demo/service";
import type { VaultData } from "../../core/domain/vault";

export type DemoPhase =
  | { kind: "login" }
  | { kind: "verify"; email: string; purpose: "login" | "recover" }
  | { kind: "setup"; email: string }
  | { kind: "key"; email: string; key: string }
  | { kind: "locked"; email: string }
  | { kind: "recover"; email: string }
  | { kind: "unlocked"; email: string; data: VaultData };

export function useDemoSession() {
  const [phase, setPhase] = useState<DemoPhase>({
    kind: "locked",
    email: "lin@example.com",
  });
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [idleMinutes, setIdleMinutes] = useState(5);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    localStorage.getItem("keyora-theme") === "dark" ? "dark" : "light",
  );
  const [service, setService] = useState(createDemoService);
  const epoch = useRef(0);
  const running = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const lastActivity = useRef(Date.now());
  const vaultEmail = useRef("lin@example.com");
  const deleted = useRef(false);

  const lock = useCallback((broadcast = true) => {
    epoch.current++;
    running.current = false;
    setBusy(false);
    setNotice("密码库已锁定，未保存的明文草稿已清除。");
    setPhase({ kind: "locked", email: vaultEmail.current });
    if (broadcast) channel.current?.postMessage("lock");
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("keyora-theme", theme);
  }, [theme]);

  useEffect(() => {
    const shared = new BroadcastChannel("keyora-demo-lock");
    channel.current = shared;
    shared.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === "lock") lock(false);
      if (event.data === "logout") {
        lock(false);
        setPhase({ kind: "login" });
        setNotice("会话已退出，请重新验证邮箱。");
      }
    };
    return () => {
      shared.close();
      channel.current = null;
    };
  }, [lock]);

  useEffect(() => {
    if (phase.kind !== "unlocked") return;
    lastActivity.current = Date.now();
    const activity = () => {
      lastActivity.current = Date.now();
    };
    const check = () => {
      if (Date.now() - lastActivity.current >= idleMinutes * 60_000) lock();
    };
    window.addEventListener("pointerdown", activity, { passive: true });
    window.addEventListener("pointermove", activity, { passive: true });
    window.addEventListener("wheel", activity, { passive: true });
    window.addEventListener("keydown", activity);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 1000);
    return () => {
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("pointermove", activity);
      window.removeEventListener("wheel", activity);
      window.removeEventListener("keydown", activity);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
    };
  }, [phase.kind, idleMinutes, lock]);

  async function run<T>(
    operation: (current: StillCurrent) => Promise<T>,
    success: (value: T) => void,
    failure?: (error: Error) => void,
  ): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    const token = epoch.current;
    const current = () => token === epoch.current;
    setBusy(true);
    setNotice("");
    try {
      const value = await operation(current);
      if (!current()) return false;
      success(value);
      return true;
    } catch (error) {
      if (
        !current() ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        return false;
      const problem =
        error instanceof Error ? error : new Error("操作失败，请重试。");
      setNotice(problem.message);
      failure?.(problem);
      return false;
    } finally {
      if (current()) {
        running.current = false;
        setBusy(false);
      }
    }
  }

  function updateData(data: VaultData) {
    setPhase((previous) =>
      previous.kind === "unlocked" ? { ...previous, data } : previous,
    );
  }
  function cancelPending() {
    epoch.current++;
    running.current = false;
    setBusy(false);
  }
  function showAuth(next: Exclude<DemoPhase, { kind: "unlocked" }>) {
    cancelPending();
    setPhase(next);
  }
  function reset() {
    epoch.current++;
    running.current = false;
    deleted.current = false;
    setBusy(false);
    setService(createDemoService());
    vaultEmail.current = "lin@example.com";
    setPhase({ kind: "locked", email: "lin@example.com" });
    setScenario("normal");
    setNotice("演示已重置，所有示例已恢复。");
    channel.current?.postMessage("lock");
  }
  function openVault(data: VaultData, email: string) {
    vaultEmail.current = email;
    setPhase({ kind: "unlocked", data, email });
  }
  function logout() {
    lock();
    setPhase({ kind: "login" });
    channel.current?.postMessage("logout");
    setNotice("已退出所有演示设备。已复制或下载的数据无法收回。");
  }
  return {
    phase,
    showAuth,
    service,
    scenario,
    setScenario,
    notice,
    setNotice,
    busy,
    run,
    cancelPending,
    updateData,
    reset,
    lock,
    openVault,
    logout,
    idleMinutes,
    setIdleMinutes,
    theme,
    setTheme,
    vaultEmail,
    deleted,
  };
}
export type DemoController = ReturnType<typeof useDemoSession>;
