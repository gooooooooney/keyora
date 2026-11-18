import { useQuery } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type {
  VaultReply,
  VaultTask,
  VaultView,
} from "../../contracts/vault-worker";
import { idleChoices, useVaultPreferences } from "./preferences";
import {
  createVaultBridge,
  type VaultBridge,
  VaultTaskInvalid,
} from "./vault-bridge";

type View = VaultView | { kind: "checking" } | { kind: "unavailable" };

export function useVaultSession(email: string) {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const idleMinutes = useVaultPreferences((state) => state.idleMinutes);
  const setIdleMinutes = useVaultPreferences((state) => state.setIdleMinutes);
  const theme = useVaultPreferences((state) => state.theme);
  const setTheme = useVaultPreferences((state) => state.setTheme);
  const bridge = useRef<VaultBridge | null>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const running = useRef(false);
  const backgroundRead = useRef<Promise<VaultReply | null> | null>(null);
  const activeTask = useRef<VaultTask["kind"] | null>(null);
  const currentView = useRef<View>(view);
  const dirty = useRef(false);
  const keyPrepared = useRef(false);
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
    backgroundRead.current = null;
    activeTask.current = null;
    dirty.current = false;
    keyPrepared.current = false;
    currentView.current = next;
    setBusy(false);
    setView(next);
    setEpoch(generation.current);
    setNotice("密码库已锁定，未保存的内容已清除。");
    if (broadcast) channel.current?.postMessage("lock");
  }, []);
  const execute = useCallback(
    async (task: VaultTask, token: number, success: string) => {
      try {
        if (!mounted.current || token !== generation.current) return null;
        bridge.current ??= createVaultBridge();
        const reply = await bridge.current.run(task);
        if (!mounted.current || token !== generation.current) return null;
        if (reply.kind === "error" && reply.code === "expired") {
          lock();
          window.dispatchEvent(new Event("keyora-account-expired"));
          return reply;
        }
        if (reply.kind === "account-deleted") {
          lock(false);
          channel.current?.postMessage("logout");
          window.dispatchEvent(new Event("keyora-account-deleted"));
          return reply;
        }
        const next: View =
          reply.kind === "error" &&
          (currentView.current.kind === "checking" ||
            currentView.current.kind === "unavailable") &&
          reply.code === "unavailable"
            ? { kind: "unavailable" }
            : reply.view;
        if (reply.kind === "key-change-prepared") keyPrepared.current = true;
        if (
          task.kind === "cancel-key-change" ||
          (task.kind === "confirm-key-change" &&
            (reply.kind === "result" ||
              (reply.kind === "error" && reply.code === "conflict")))
        )
          keyPrepared.current = false;
        if (task.kind === "confirm-key-change" && reply.kind === "result")
          channel.current?.postMessage("update");
        const previous = currentView.current;
        if (
          (previous.kind === "open" || previous.kind === "recovery") &&
          next.kind !== "open" &&
          next.kind !== "recovery"
        )
          lock(task.kind !== "confirm-key-change");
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
      }
    },
    [lock],
  );
  const perform = useCallback(
    async (task: VaultTask, success = "") => {
      if (running.current || !mounted.current) return null;
      running.current = true;
      activeTask.current = task.kind;
      const token = generation.current;
      setBusy(true);
      setNotice("");
      try {
        if (backgroundRead.current) await backgroundRead.current;
        return await execute(task, token, success);
      } finally {
        if (mounted.current && token === generation.current) {
          running.current = false;
          activeTask.current = null;
          setBusy(false);
        }
      }
    },
    [execute],
  );
  const checkIdle = useCallback(() => {
    const current = currentView.current;
    if (
      (current.kind === "open" ||
        current.kind === "recovery" ||
        keyPrepared.current) &&
      Date.now() - activity.current >= idleMinutes * 60000
    ) {
      lock();
      return false;
    }
    return true;
  }, [idleMinutes, lock]);
  const { refetch } = useQuery({
    queryKey: ["vault-sync", email, epoch],
    enabled: view.kind === "open" && view.write === "idle" && !busy,
    initialData: null,
    gcTime: 0,
    staleTime: Infinity,
    refetchInterval: 30000,
    refetchOnReconnect: "always",
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async () => {
      const current = currentView.current;
      if (
        epoch !== generation.current ||
        running.current ||
        current.kind !== "open" ||
        current.write !== "idle" ||
        !checkIdle()
      )
        return null;
      const read = execute({ kind: "refresh", cleanup: false }, epoch, "");
      backgroundRead.current = read;
      try {
        const reply = await read;
        if (reply?.kind === "error") throw new Error(reply.message);
        return null;
      } finally {
        if (backgroundRead.current === read) backgroundRead.current = null;
      }
    },
  });
  const refreshInBackground = useCallback(() => {
    if (currentView.current.kind === "open")
      void refetch({ cancelRefetch: false });
  }, [refetch]);
  useLayoutEffect(() => {
    mounted.current = true;
    setEpoch(generation.current);
    return () => {
      mounted.current = false;
      generation.current++;
      running.current = false;
      backgroundRead.current = null;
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
      if (event.data === "logout")
        window.dispatchEvent(new Event("keyora-account-expired"));
      if (event.data === "update") refreshInBackground();
    };
    return () => {
      channel.current = null;
      shared.close();
    };
  }, [email, lock, refreshInBackground]);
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
    const focus = () => {
      if (checkIdle()) refreshInBackground();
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
        keyPrepared.current ||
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
    const timer = setInterval(checkIdle, 1000);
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
    };
  }, [checkIdle, lock, refreshInBackground]);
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
        keyPrepared.current ||
        activeTask.current === "prepare-key-change" ||
        activeTask.current === "confirm-key-change" ||
        activeTask.current === "unlock"
      );
    },
    hasUnsaved() {
      const current = currentView.current;
      return (
        dirty.current ||
        keyPrepared.current ||
        current.kind === "recovery" ||
        (current.kind === "open" && current.write === "unknown") ||
        activeTask.current === "apply" ||
        activeTask.current === "restore-backup" ||
        activeTask.current === "delete-account" ||
        activeTask.current === "confirm-setup"
      );
    },
    signalUpdate() {
      channel.current?.postMessage("update");
    },
  };
}
export type VaultController = ReturnType<typeof useVaultSession>;
