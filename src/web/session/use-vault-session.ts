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
import type { BiometricMode } from "../../core/crypto/biometric";
import { encodeBase64Url } from "../../core/crypto/encoding";
import {
  clearWebBiometricForAccount,
  createWebBiometricCredential,
  defaultBiometricStorage,
  detectWebBiometricCapability,
  normalizeAccountEmail,
  setBiometricOptedOut,
  useBiometricBridgeStore,
  verifyWebBiometricCredential,
  type WebBiometricCapability,
} from "./biometrics";
import { clampIdleMinutes, useVaultPreferences } from "./preferences";
import { defaultSnapshotCache } from "./snapshot-cache";
import {
  createVaultBridge,
  type VaultBridge,
  VaultTaskInvalid,
} from "./vault-bridge";

type View = VaultView | { kind: "checking" } | { kind: "unavailable" };

export function useVaultSession(
  email: string,
  options?: { offlineMode?: boolean },
) {
  const offlineMode = options?.offlineMode === true;
  const [view, setView] = useState<View>({ kind: "checking" });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyTask, setBusyTask] = useState<VaultTask["kind"] | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [offlineSavedAt, setOfflineSavedAt] = useState<number | null>(null);
  const [biometricCapability, setBiometricCapability] =
    useState<WebBiometricCapability>({
      available: false,
      platform: "other",
      label: "本机生物识别",
    });
  const [biometricChecking, setBiometricChecking] = useState(true);
  const [biometricEnrolled, setBiometricEnrolled] = useState(false);
  const [biometricMode, setBiometricMode] = useState<BiometricMode | null>(
    null,
  );
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [pendingBiometricSetup, setPendingBiometricSetup] = useState(false);
  const idleMinutes = useVaultPreferences((state) => state.idleMinutes);
  const setIdleMinutes = useVaultPreferences((state) => state.setIdleMinutes);
  const theme = useVaultPreferences((state) => state.theme);
  const setTheme = useVaultPreferences((state) => state.setTheme);
  const bridge = useRef<VaultBridge | null>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const running = useRef(false);
  const biometricBusyRef = useRef(false);
  const biometricCapabilityRef = useRef(biometricCapability);
  biometricCapabilityRef.current = biometricCapability;
  const backgroundRead = useRef<Promise<VaultReply | null> | null>(null);
  const activeTask = useRef<VaultTask["kind"] | null>(null);
  const currentView = useRef<View>(view);
  const dirty = useRef(false);
  const keyPrepared = useRef(false);
  const activity = useRef(Date.now());
  const channel = useRef<BroadcastChannel | null>(null);
  currentView.current = view;
  const clearBiometricLocal = useCallback(
    async (broadcast = false) => {
      await clearWebBiometricForAccount(email);
      if (mounted.current) {
        setBiometricEnrolled(false);
        setBiometricMode(null);
        setPendingBiometricSetup(false);
      }
      if (broadcast) channel.current?.postMessage("biometric-changed");
    },
    [email],
  );
  const refreshBiometricState = useCallback(async () => {
    const [capability, record] = await Promise.all([
      detectWebBiometricCapability(),
      defaultBiometricStorage.get(email),
    ]);
    if (!mounted.current) return;
    setBiometricCapability(capability);
    setBiometricEnrolled(capability.available && Boolean(record));
    setBiometricMode(
      capability.available && record ? record.envelope.mode : null,
    );
    setBiometricChecking(false);
  }, [email]);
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
    biometricBusyRef.current = false;
    backgroundRead.current = null;
    activeTask.current = null;
    dirty.current = false;
    keyPrepared.current = false;
    currentView.current = next;
    setBusy(false);
    setBusyTask(null);
    setBiometricBusy(false);
    setPendingBiometricSetup(false);
    setOfflineSavedAt(null);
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
          void clearBiometricLocal();
          void defaultSnapshotCache.clear(email);
          lock();
          window.dispatchEvent(new Event("keyora-account-expired"));
          return reply;
        }
        if (reply.kind === "account-deleted") {
          void clearBiometricLocal();
          void defaultSnapshotCache.clear(email);
          lock(false);
          channel.current?.postMessage("logout");
          window.dispatchEvent(new Event("keyora-account-deleted"));
          return reply;
        }
        if (reply.kind === "result")
          setOfflineSavedAt(reply.offline ? reply.offline.savedAt : null);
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
        if (task.kind === "confirm-key-change" && reply.kind === "result") {
          void clearBiometricLocal(true);
          channel.current?.postMessage("update");
        }
        if (task.kind === "restore-backup" && reply.kind === "result")
          void clearBiometricLocal(true);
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
    [clearBiometricLocal, email, lock],
  );
  const perform = useCallback(
    async (task: VaultTask, success = "") => {
      if (running.current || !mounted.current) return null;
      running.current = true;
      activeTask.current = task.kind;
      const token = generation.current;
      setBusy(true);
      setBusyTask(task.kind);
      setNotice("");
      try {
        if (backgroundRead.current) await backgroundRead.current;
        return await execute(task, token, success);
      } finally {
        if (mounted.current && token === generation.current) {
          running.current = false;
          activeTask.current = null;
          setBusy(false);
          setBusyTask(null);
        }
      }
    },
    [execute],
  );
  const checkIdle = useCallback(() => {
    if (idleMinutes === 0) return true;
    const current = currentView.current;
    if (
      (current.kind === "open" ||
        current.kind === "recovery" ||
        keyPrepared.current) &&
      Date.now() - activity.current >= idleMinutes * 60000
    ) {
      lock(false);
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
      const read = execute(
        { kind: "refresh", cleanup: false, accountEmail: email },
        epoch,
        "",
      );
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
  const enableBiometric = useCallback(
    async (options?: { fromUnlock?: boolean }): Promise<boolean> => {
      if (
        !mounted.current ||
        biometricBusyRef.current ||
        running.current ||
        currentView.current.kind !== "open"
      )
        return false;
      const capability = biometricCapabilityRef.current;
      if (!capability.available) {
        setNotice(capability.reason ?? "当前设备不支持本机生物识别解锁。");
        return false;
      }
      const token = generation.current;
      biometricBusyRef.current = true;
      setBiometricBusy(true);
      setPendingBiometricSetup(false);
      setNotice("");
      try {
        const draft = await createWebBiometricCredential(email);
        if (
          !mounted.current ||
          token !== generation.current ||
          currentView.current.kind !== "open"
        ) {
          if (draft.status === "ok") draft.wrappingSecret.fill(0);
          return false;
        }
        if (draft.status === "cancelled") {
          if (options?.fromUnlock) {
            setPendingBiometricSetup(true);
            setNotice(
              `密码库已解锁。点击上方按钮即可完成${capability.label}绑定。`,
            );
          } else {
            setNotice(`已取消${capability.label}快速解锁设置。`);
          }
          return false;
        }
        if (draft.status === "error") {
          setNotice(draft.reason);
          return false;
        }
        try {
          const reply = await perform({
            kind: "wrap-biometric-key",
            mode: draft.mode,
            accountEmail: normalizeAccountEmail(email),
            credentialId: draft.credentialId,
            wrappingSecret: encodeBase64Url(draft.wrappingSecret),
          });
          if (!mounted.current || token !== generation.current) return false;
          if (reply?.kind !== "biometric-key-wrapped") return false;
          await defaultBiometricStorage.set({
            accountEmail: normalizeAccountEmail(email),
            envelope: reply.envelope,
            transports: draft.transports,
            prfSalt: draft.prfSalt,
            uvKey: draft.uvKey,
            uvKeyNonce: draft.uvKeyNonce,
            uvWrappedSecret: draft.uvWrappedSecret,
            createdAt: Date.now(),
          });
          if (!mounted.current || token !== generation.current) return false;
          setBiometricEnrolled(true);
          setBiometricMode(draft.mode);
          setPendingBiometricSetup(false);
          setBiometricOptedOut(false);
          setNotice(`已开启${capability.label}快速解锁。`);
          channel.current?.postMessage("biometric-changed");
          return true;
        } catch {
          if (mounted.current && token === generation.current)
            setNotice(`无法保存${capability.label}凭据，请稍后重试。`);
          return false;
        } finally {
          draft.wrappingSecret.fill(0);
        }
      } finally {
        if (mounted.current && token === generation.current) {
          biometricBusyRef.current = false;
          setBiometricBusy(false);
        }
      }
    },
    [email, perform],
  );
  const disableBiometric = useCallback(async () => {
    setBiometricOptedOut(true);
    await clearBiometricLocal(true);
    if (mounted.current)
      setNotice(`已关闭${biometricCapabilityRef.current.label}快速解锁。`);
  }, [clearBiometricLocal]);
  const unlockWithBiometric = useCallback(async (): Promise<
    "unlocked" | "cancelled" | "fallback"
  > => {
    if (
      !mounted.current ||
      running.current ||
      biometricBusyRef.current ||
      currentView.current.kind !== "locked"
    )
      return "cancelled";
    const capability = biometricCapabilityRef.current;
    if (!capability.available) return "fallback";
    const token = generation.current;
    biometricBusyRef.current = true;
    setBiometricBusy(true);
    setNotice("");
    try {
      const record = await defaultBiometricStorage.get(email);
      if (!mounted.current || token !== generation.current) return "cancelled";
      if (!record) {
        setBiometricEnrolled(false);
        setBiometricMode(null);
        setNotice(`未找到${capability.label}凭据，请输入主密码解锁。`);
        return "fallback";
      }
      const verified = await verifyWebBiometricCredential(record);
      if (!mounted.current || token !== generation.current) {
        if (verified.status === "ok") verified.wrappingSecret.fill(0);
        return "cancelled";
      }
      if (verified.status === "cancelled") {
        setNotice(`已取消${capability.label}验证，可重试或输入主密码解锁。`);
        return "cancelled";
      }
      if (verified.status === "invalid") {
        await clearBiometricLocal(true);
        setNotice(verified.reason);
        return "fallback";
      }
      if (verified.status === "error") {
        setNotice(verified.reason);
        return "fallback";
      }
      try {
        const reply = await perform({
          kind: "unlock-biometric",
          accountEmail: email,
          envelope: verified.envelope,
          wrappingSecret: encodeBase64Url(verified.wrappingSecret),
          ...(offlineMode ? { preferCache: true } : {}),
        });
        if (!mounted.current || token !== generation.current)
          return "cancelled";
        if (reply?.kind === "result" && reply.view.kind === "open") {
          activity.current = Date.now();
          return "unlocked";
        }
        if (reply?.kind === "error" && reply.code === "invalid") {
          await clearBiometricLocal(true);
        }
        return "fallback";
      } finally {
        verified.wrappingSecret.fill(0);
      }
    } finally {
      if (mounted.current && token === generation.current) {
        biometricBusyRef.current = false;
        setBiometricBusy(false);
      }
    }
  }, [clearBiometricLocal, email, offlineMode, perform]);
  const dismissBiometricPrompt = useCallback(() => {
    setBiometricOptedOut(true);
    setPendingBiometricSetup(false);
  }, []);
  useLayoutEffect(() => {
    mounted.current = true;
    setEpoch(generation.current);
    return () => {
      mounted.current = false;
      generation.current++;
      running.current = false;
      biometricBusyRef.current = false;
      backgroundRead.current = null;
      activeTask.current = null;
      bridge.current?.close();
      bridge.current = null;
      dirty.current = false;
    };
  }, []);
  // 首次挂载（或切换账号）执行初始检视；同一账号从离线模式切回在线时
  // 平滑恢复：已解锁则直接刷新同步（不卸载、不锁库），未解锁则重新联网检视。
  const sessionInit = useRef<{ email: string; offlineMode: boolean } | null>(
    null,
  );
  useEffect(() => {
    const previous = sessionInit.current;
    sessionInit.current = { email, offlineMode };
    if (!previous || previous.email !== email) {
      void perform({
        kind: "inspect",
        accountEmail: email,
        ...(offlineMode ? { preferCache: true } : {}),
      });
      return;
    }
    if (previous.offlineMode && !offlineMode && mounted.current) {
      if (currentView.current.kind === "open") {
        void perform({ kind: "refresh", cleanup: false, accountEmail: email });
      } else {
        void perform({ kind: "inspect", accountEmail: email });
      }
    }
  }, [email, offlineMode, perform]);
  useEffect(() => {
    void refreshBiometricState();
  }, [refreshBiometricState]);
  useEffect(() => {
    useBiometricBridgeStore.getState().sync({
      email,
      capability: biometricCapability,
      checking: biometricChecking,
      enrolled: biometricEnrolled,
      mode: biometricMode,
      vaultOpen: view.kind === "open",
      busy: busy || biometricBusy,
      actions: {
        enable: () => enableBiometric(),
        disable: disableBiometric,
      },
    });
  }, [
    biometricBusy,
    biometricCapability,
    biometricChecking,
    biometricEnrolled,
    biometricMode,
    busy,
    disableBiometric,
    email,
    enableBiometric,
    view.kind,
  ]);
  useEffect(() => {
    return () => {
      useBiometricBridgeStore.getState().sync({
        actions: null,
        vaultOpen: false,
        busy: false,
      });
    };
  }, []);
  useEffect(() => {
    const shared = new BroadcastChannel(`keyora-vault:${email}`);
    channel.current = shared;
    shared.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === "lock" || event.data === "logout") lock(false);
      if (event.data === "logout") {
        void clearBiometricLocal();
        void defaultSnapshotCache.clear(email);
        window.dispatchEvent(new Event("keyora-account-expired"));
      }
      if (event.data === "update") refreshInBackground();
      if (event.data === "biometric-changed") void refreshBiometricState();
    };
    return () => {
      channel.current = null;
      shared.close();
    };
  }, [
    clearBiometricLocal,
    email,
    lock,
    refreshBiometricState,
    refreshInBackground,
  ]);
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
    const timer = idleMinutes > 0 ? setInterval(checkIdle, 1000) : undefined;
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
  }, [checkIdle, idleMinutes, lock, refreshInBackground]);
  return {
    view,
    notice,
    setNotice,
    busy: busy || biometricBusy,
    refreshing: busy && busyTask === "refresh",
    epoch,
    offlineMode,
    offlineSavedAt,
    lock,
    perform,
    theme,
    setTheme,
    idleMinutes,
    biometric: {
      capability: biometricCapability,
      checking: biometricChecking,
      enrolled: biometricEnrolled,
      mode: biometricMode,
      busy: biometricBusy,
      pendingSetup: pendingBiometricSetup,
      enable: enableBiometric,
      disable: disableBiometric,
      unlock: unlockWithBiometric,
      dismissPrompt: dismissBiometricPrompt,
    },
    isCurrent(token: number) {
      return mounted.current && token === generation.current;
    },
    setIdleMinutes(value: number) {
      activity.current = Date.now();
      setIdleMinutes(clampIdleMinutes(value));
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
        activeTask.current === "unlock" ||
        activeTask.current === "unlock-biometric" ||
        activeTask.current === "wrap-biometric-key"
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
