import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { VaultTask, VaultView } from "../../contracts/vault-worker";
import {
  createVaultBridge,
  type VaultBridge,
  VaultTaskInvalid,
} from "./vault-bridge";

type View = VaultView | { kind: "checking" } | { kind: "unavailable" };
const idleChoices = [1, 5, 15] as const;
export function useVaultSession(email: string) {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [idleMinutes, setIdleMinutes] = useState(() => {
    const stored = Number(localStorage.getItem("keyora-idle-minutes"));
    return idleChoices.find((choice) => choice === stored) ?? 5;
  });
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    localStorage.getItem("keyora-theme") === "dark" ? "dark" : "light",
  );
  const bridge = useRef<VaultBridge | null>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const running = useRef(false);
  const activeTask = useRef<VaultTask["kind"] | null>(null);
  const currentView = useRef<View>(view);
  const dirty = useRef(false);
  const activity = useRef(Date.now());
  const channel = useRef<BroadcastChannel | null>(null);
  currentView.current = view;
  const lock = useCallback((broadcast = true) => {
    const previous = currentView.current;
    const notCreated =
      previous.kind === "absent" ||
      (previous.kind === "recovery" &&
        previous.write === "idle" &&
        activeTask.current !== "confirm-setup");
    const next: View = notCreated ? { kind: "absent" } : { kind: "locked" };
    generation.current++;
    bridge.current?.close();
    bridge.current = null;
    running.current = false;
    activeTask.current = null;
    dirty.current = false;
    currentView.current = next;
    setBusy(false);
    setView(next);
    setEpoch(generation.current);
    setNotice("密码库已锁定，未保存的内容已清除。");
    if (broadcast) channel.current?.postMessage("lock");
  }, []);
  const perform = useCallback(
    async (task: VaultTask, success = "") => {
      if (running.current || !mounted.current) return null;
      running.current = true;
      activeTask.current = task.kind;
      const token = generation.current;
      setBusy(true);
      setNotice("");
      try {
        bridge.current ??= createVaultBridge();
        const reply = await bridge.current.run(task);
        if (!mounted.current || token !== generation.current) return null;
        if (reply.kind === "error" && reply.code === "expired") {
          lock();
          window.dispatchEvent(new Event("keyora-account-expired"));
          return reply;
        }
        const next: View =
          reply.kind === "error" &&
          (currentView.current.kind === "checking" ||
            currentView.current.kind === "unavailable") &&
          reply.code === "unavailable"
            ? { kind: "unavailable" }
            : reply.view;
        const previous = currentView.current;
        if (
          (previous.kind === "open" || previous.kind === "recovery") &&
          next.kind !== "open" &&
          next.kind !== "recovery"
        )
          lock();
        currentView.current = next;
        setView(next);
        if (reply.kind === "error") setNotice(reply.message);
        else if (success) setNotice(success);
        return reply;
      } catch (error) {
        if (
          mounted.current &&
          token === generation.current &&
          error instanceof VaultTaskInvalid
        ) {
          setNotice(error.message);
          return null;
        }
        if (mounted.current && token === generation.current) {
          const initial =
            currentView.current.kind === "checking" ||
            currentView.current.kind === "unavailable";
          lock(false);
          if (initial) {
            currentView.current = { kind: "unavailable" };
            setView({ kind: "unavailable" });
          }
          setNotice("暂时无法启动密码库，请重新读取后重试。");
        }
        return null;
      } finally {
        if (mounted.current && token === generation.current) {
          running.current = false;
          activeTask.current = null;
          setBusy(false);
        }
      }
    },
    [lock],
  );
  useLayoutEffect(() => {
    mounted.current = true;
    setEpoch(generation.current);
    return () => {
      mounted.current = false;
      generation.current++;
      running.current = false;
      activeTask.current = null;
      bridge.current?.close();
      bridge.current = null;
      dirty.current = false;
    };
  }, []);
  useEffect(() => {
    void perform({ kind: "inspect" });
  }, [perform]);
  useEffect(() => {
    const shared = new BroadcastChannel(`keyora-vault:${email}`);
    channel.current = shared;
    shared.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === "lock" || event.data === "logout") lock(false);
      if (event.data === "update" && currentView.current.kind === "open")
        void perform({ kind: "refresh", cleanup: !dirty.current });
    };
    return () => {
      channel.current = null;
      shared.close();
    };
  }, [email, lock, perform]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("keyora-theme", theme);
  }, [theme]);
  useEffect(() => {
    localStorage.setItem("keyora-idle-minutes", String(idleMinutes));
  }, [idleMinutes]);
  useEffect(() => {
    const touch = () => {
      activity.current = Date.now();
    };
    const check = () => {
      const current = currentView.current;
      if (
        (current.kind === "open" || current.kind === "recovery") &&
        Date.now() - activity.current >= idleMinutes * 60000
      ) {
        lock();
        return false;
      }
      return true;
    };
    const focus = () => {
      if (check() && currentView.current.kind === "open")
        void perform({ kind: "refresh", cleanup: !dirty.current });
    };
    const visible = () => {
      if (document.visibilityState === "visible") focus();
    };
    const pagehide = () => {
      flushSync(() => lock(false));
    };
    const externalLock = () => lock();
    const beforeunload = (event: BeforeUnloadEvent) => {
      const current = currentView.current;
      if (
        dirty.current ||
        current.kind === "recovery" ||
        (current.kind === "open" && current.write === "unknown")
      )
        event.preventDefault();
    };
    window.addEventListener("pointerdown", touch, { passive: true });
    window.addEventListener("pointermove", touch, { passive: true });
    window.addEventListener("wheel", touch, { passive: true });
    window.addEventListener("keydown", touch);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("beforeunload", beforeunload);
    window.addEventListener("keyora-vault-lock", externalLock);
    const timer = setInterval(check, 1000);
    const refresh = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        check() &&
        currentView.current.kind === "open"
      )
        void perform({ kind: "refresh", cleanup: !dirty.current });
    }, 30000);
    return () => {
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("pointermove", touch);
      window.removeEventListener("wheel", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("beforeunload", beforeunload);
      window.removeEventListener("keyora-vault-lock", externalLock);
      clearInterval(timer);
      clearInterval(refresh);
    };
  }, [idleMinutes, lock, perform]);
  return {
    view,
    notice,
    setNotice,
    busy,
    epoch,
    lock,
    perform,
    theme,
    setTheme,
    idleMinutes,
    isCurrent(token: number) {
      return mounted.current && token === generation.current;
    },
    setIdleMinutes(value: number) {
      const choice = idleChoices.find((item) => item === value);
      if (choice) {
        activity.current = Date.now();
        setIdleMinutes(choice);
      }
    },
    markDirty(value: boolean) {
      dirty.current = value;
    },
    canLock() {
      return (
        currentView.current.kind === "open" ||
        currentView.current.kind === "recovery" ||
        activeTask.current === "prepare-setup" ||
        activeTask.current === "unlock"
      );
    },
    hasUnsaved() {
      const current = currentView.current;
      return (
        dirty.current ||
        current.kind === "recovery" ||
        (current.kind === "open" && current.write === "unknown") ||
        activeTask.current === "apply" ||
        activeTask.current === "confirm-setup"
      );
    },
    signalUpdate() {
      channel.current?.postMessage("update");
    },
  };
}
export type VaultController = ReturnType<typeof useVaultSession>;
