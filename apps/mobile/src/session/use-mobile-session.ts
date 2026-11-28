import {
  type AuthTransport,
  createAuthTransport,
} from "@keyora/adapters/http/auth/client";
import type { AccountSession } from "@keyora/contracts/auth";
import type { VaultIntent, VaultView } from "@keyora/contracts/vault-worker";
import * as Clipboard from "expo-clipboard";
import { create } from "zustand";
import { mobileCryptoEngine } from "../crypto/engine";
import {
  clearSessionToken,
  DEFAULT_IDLE_MINUTES,
  loadPersistedConfig,
  normalizeServerUrl,
  saveIdleMinutes,
  saveServerUrl,
  saveSessionToken,
  saveThemeMode,
} from "../storage/secure";
import type { ThemeMode } from "../theme/tokens";
import { createMobileVaultService, MobileVaultError } from "./vault-service";

export type AuthPhase = "booting" | "signed-out" | "signed-in";

const CLIPBOARD_CLEAR_MS = 30_000;

let activeToken: string | null = null;
let authTransport: AuthTransport | null = null;
let vaultService: ReturnType<typeof createMobileVaultService> | null = null;
let clipboardTimer: ReturnType<typeof setTimeout> | null = null;
let lastCopiedSecret: string | null = null;
let backgroundedAt: number | null = null;

function configureClients(serverUrl: string) {
  authTransport = createAuthTransport({
    baseUrl: serverUrl,
    credentials: "omit",
    getHeaders: () => ({
      "x-keyora-client": "mobile",
      ...(activeToken ? { authorization: `Bearer ${activeToken}` } : {}),
    }),
  });
  vaultService = createMobileVaultService({
    baseUrl: serverUrl,
    getToken: () => activeToken,
    crypto: mobileCryptoEngine,
  });
}

async function clearClipboardIfOwned() {
  if (clipboardTimer) {
    clearTimeout(clipboardTimer);
    clipboardTimer = null;
  }
  if (!lastCopiedSecret) return;
  const expected = lastCopiedSecret;
  lastCopiedSecret = null;
  try {
    const current = await Clipboard.getStringAsync();
    if (current === expected) {
      await Clipboard.setStringAsync("");
    }
  } catch {
    // ignore clipboard access errors when app is backgrounded
  }
}

export type MobileSessionState = {
  phase: AuthPhase;
  serverUrl: string;
  account: AccountSession | null;
  vault: VaultView;
  busy: boolean;
  busyMessage: string | null;
  error: string | null;
  notice: string | null;
  idleMinutes: number;
  themeMode: ThemeMode;

  bootstrap: () => Promise<void>;
  signIn: (serverUrl: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  revokeAllSessions: () => Promise<void>;
  unlock: (masterPassword: string) => Promise<void>;
  prepareSetup: (masterPassword: string) => Promise<void>;
  confirmSetup: (recoverySuffix: string) => Promise<void>;
  lock: () => Promise<void>;
  refresh: () => Promise<void>;
  apply: (intent: VaultIntent) => Promise<boolean>;
  reconcile: (retry: boolean) => Promise<void>;
  copySecret: (value: string, label: string) => Promise<void>;
  setIdleMinutes: (minutes: number) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  handleAppBackground: () => void;
  handleAppForeground: () => Promise<void>;
  clearFeedback: () => void;
};

export const useMobileSession = create<MobileSessionState>((set, get) => {
  async function handleVaultError(error: unknown) {
    if (error instanceof MobileVaultError && error.code === "expired") {
      await clearSessionToken();
      await clearClipboardIfOwned();
      activeToken = null;
      vaultService?.lock();
      set({
        phase: "signed-out",
        account: null,
        vault: { kind: "locked" },
        busy: false,
        busyMessage: null,
        error: "登录状态已失效，请重新登录。",
      });
      return;
    }
    const message =
      error instanceof Error ? error.message : "操作未完成，请稍后重试。";
    set({
      vault: vaultService?.view() ?? get().vault,
      busy: false,
      busyMessage: null,
      error: message,
    });
  }

  return {
    phase: "booting",
    serverUrl: "",
    account: null,
    vault: { kind: "locked" },
    busy: false,
    busyMessage: null,
    error: null,
    notice: null,
    idleMinutes: DEFAULT_IDLE_MINUTES,
    themeMode: "system",

    clearFeedback() {
      set({ error: null, notice: null });
    },

    async bootstrap() {
      set({ phase: "booting", error: null });
      const persisted = await loadPersistedConfig();
      activeToken = persisted.sessionToken;
      set({
        serverUrl: persisted.serverUrl,
        idleMinutes: persisted.idleMinutes,
        themeMode: persisted.themeMode,
      });
      if (!persisted.serverUrl || !persisted.sessionToken) {
        set({ phase: "signed-out", account: null, vault: { kind: "locked" } });
        return;
      }
      configureClients(persisted.serverUrl);
      try {
        const session = await authTransport?.getAccountSession();
        if (!session) {
          await clearSessionToken();
          activeToken = null;
          set({
            phase: "signed-out",
            account: null,
            vault: { kind: "locked" },
          });
          return;
        }
        const nextVault = (await vaultService?.inspect()) ?? { kind: "locked" };
        set({
          phase: "signed-in",
          account: session,
          vault: nextVault,
          error: null,
        });
      } catch {
        set({
          phase: "signed-out",
          account: null,
          vault: { kind: "locked" },
          error: "无法连接到服务器或会话已过期，请重新登录。",
        });
      }
    },

    async signIn(rawServerUrl, email, password) {
      set({ busy: true, busyMessage: "正在登录…", error: null, notice: null });
      try {
        const normalizedUrl = normalizeServerUrl(rawServerUrl);
        activeToken = null;
        configureClients(normalizedUrl);
        const result = await authTransport?.signIn(email.trim(), password);
        if (!result?.token) {
          throw new Error("服务器未返回移动端会话令牌，请确认后端已升级。");
        }
        activeToken = result.token;
        await Promise.all([
          saveServerUrl(normalizedUrl),
          saveSessionToken(result.token),
        ]);
        const session = await authTransport?.getAccountSession();
        if (!session) {
          throw new Error("无法读取账户会话，请重试。");
        }
        const nextVault = (await vaultService?.inspect()) ?? { kind: "locked" };
        set({
          phase: "signed-in",
          serverUrl: normalizedUrl,
          account: session,
          vault: nextVault,
          busy: false,
          busyMessage: null,
          error: null,
        });
      } catch (error) {
        activeToken = null;
        set({
          busy: false,
          busyMessage: null,
          error:
            error instanceof Error ? error.message : "登录失败，请检查信息。",
        });
      }
    },

    async signOut() {
      set({ busy: true, busyMessage: "正在退出…", error: null });
      try {
        await authTransport?.signOut();
      } catch {
        // always clear local credentials even if network fails
      }
      await clearClipboardIfOwned();
      await clearSessionToken();
      activeToken = null;
      vaultService?.lock();
      set({
        phase: "signed-out",
        account: null,
        vault: { kind: "locked" },
        busy: false,
        busyMessage: null,
        notice: "已安全退出当前设备。",
      });
    },

    async revokeAllSessions() {
      set({ busy: true, busyMessage: "正在退出所有设备…", error: null });
      try {
        await authTransport?.revokeSessions();
        await clearClipboardIfOwned();
        await clearSessionToken();
        activeToken = null;
        vaultService?.lock();
        set({
          phase: "signed-out",
          account: null,
          vault: { kind: "locked" },
          busy: false,
          busyMessage: null,
          notice: "已撤销所有设备的登录会话。",
        });
      } catch (error) {
        set({
          busy: false,
          busyMessage: null,
          error:
            error instanceof Error
              ? error.message
              : "撤销会话失败，请稍后重试。",
        });
      }
    },

    async unlock(masterPassword) {
      if (!vaultService) return;
      set({
        busy: true,
        busyMessage: "正在派生密钥并解密密码库…",
        error: null,
        notice: null,
      });
      try {
        const nextVault = await vaultService.unlock(masterPassword);
        set({
          vault: nextVault,
          busy: false,
          busyMessage: null,
          error: null,
        });
      } catch (error) {
        await handleVaultError(error);
      }
    },

    async prepareSetup(masterPassword) {
      if (!vaultService) return;
      set({
        busy: true,
        busyMessage: "正在生成主密钥与恢复密钥…",
        error: null,
        notice: null,
      });
      try {
        const nextVault = await vaultService.prepareSetup(masterPassword);
        set({
          vault: nextVault,
          busy: false,
          busyMessage: null,
          error: null,
        });
      } catch (error) {
        await handleVaultError(error);
      }
    },

    async confirmSetup(recoverySuffix) {
      if (!vaultService) return;
      set({
        busy: true,
        busyMessage: "正在提交新建密码库…",
        error: null,
        notice: null,
      });
      try {
        const nextVault = await vaultService.confirmSetup(recoverySuffix);
        set({
          vault: nextVault,
          busy: false,
          busyMessage: null,
          notice: "密码库创建完成。",
        });
      } catch (error) {
        await handleVaultError(error);
      }
    },

    async lock() {
      await clearClipboardIfOwned();
      const nextVault = vaultService?.lock() ?? { kind: "locked" };
      set({
        vault: nextVault,
        busy: false,
        busyMessage: null,
        error: null,
        notice: "密码库已锁定。",
      });
    },

    async refresh() {
      if (!vaultService) return;
      set({ busy: true, busyMessage: "正在同步…", error: null });
      try {
        const nextVault = await vaultService.refresh();
        set({
          vault: nextVault,
          busy: false,
          busyMessage: null,
          notice: "已同步最新版本。",
        });
      } catch (error) {
        await handleVaultError(error);
      }
    },

    async apply(intent) {
      if (!vaultService) return false;
      set({
        busy: true,
        busyMessage: "正在加密并保存…",
        error: null,
        notice: null,
      });
      try {
        const nextVault = await vaultService.apply(intent);
        set({
          vault: nextVault,
          busy: false,
          busyMessage: null,
          notice: "已加密保存。",
        });
        return true;
      } catch (error) {
        await handleVaultError(error);
        return false;
      }
    },

    async reconcile(retry) {
      if (!vaultService) return;
      set({ busy: true, busyMessage: "正在核对保存结果…", error: null });
      try {
        const nextVault = await vaultService.reconcile(retry);
        set({
          vault: nextVault,
          busy: false,
          busyMessage: null,
          notice: "同步状态已确认。",
        });
      } catch (error) {
        await handleVaultError(error);
      }
    },

    async copySecret(value, label) {
      await Clipboard.setStringAsync(value);
      lastCopiedSecret = value;
      if (clipboardTimer) clearTimeout(clipboardTimer);
      clipboardTimer = setTimeout(() => {
        void clearClipboardIfOwned();
      }, CLIPBOARD_CLEAR_MS);
      set({ notice: `已复制${label}（30 秒后自动清空剪贴板）` });
    },

    async setIdleMinutes(minutes) {
      await saveIdleMinutes(minutes);
      set({ idleMinutes: minutes });
    },

    async setThemeMode(mode) {
      await saveThemeMode(mode);
      set({ themeMode: mode });
    },

    handleAppBackground() {
      if (get().vault.kind === "open") {
        backgroundedAt = Date.now();
      }
    },

    async handleAppForeground() {
      const state = get();
      if (state.vault.kind !== "open") {
        backgroundedAt = null;
        return;
      }
      if (
        backgroundedAt !== null &&
        Date.now() - backgroundedAt >= state.idleMinutes * 60_000
      ) {
        backgroundedAt = null;
        await get().lock();
        return;
      }
      backgroundedAt = null;
    },
  };
});
