import {
  type AuthTransport,
  createAuthTransport,
} from "@keyora/adapters/http/auth/client";
import type { AccountSession } from "@keyora/contracts/auth";
import type { VaultIntent, VaultView } from "@keyora/contracts/vault-worker";
import * as Clipboard from "expo-clipboard";
import { create } from "zustand";
import {
  authenticateAndReadVaultKey,
  type BiometricCapability,
  clearBiometricVaultKey,
  detectBiometricCapability,
  isBiometricUnlockEnabled,
  saveBiometricVaultKey,
} from "../auth/biometrics";
import { mobileCryptoEngine } from "../crypto/engine";
import { loggedFetch } from "../debug/network-log";
import {
  clearSessionToken,
  DEFAULT_IDLE_MINUTES,
  loadPersistedConfig,
  normalizeServerUrl,
  saveIdleMinutes,
  savePreventScreenCapture,
  saveServerUrl,
  saveSessionToken,
  saveThemeMode,
  saveThemePreset,
} from "../storage/secure";
import { mobileSnapshotCache } from "../storage/snapshot-cache";
import {
  applySystemColorScheme,
  DEFAULT_THEME_PRESET,
  setActiveThemePreset,
  type ThemeMode,
  type ThemePreset,
} from "../theme";
import { createMobileVaultService, MobileVaultError } from "./vault-service";

export type AuthPhase = "booting" | "signed-out" | "signed-in" | "offline";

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
    request: loggedFetch,
    credentials: "omit",
    getHeaders: () => ({
      "x-keyora-client": "mobile",
      ...(activeToken ? { authorization: `Bearer ${activeToken}` } : {}),
    }),
  });
  vaultService = createMobileVaultService({
    baseUrl: serverUrl,
    request: loggedFetch,
    getToken: () => activeToken,
    crypto: mobileCryptoEngine,
    cache: mobileSnapshotCache,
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

const DEFAULT_BIOMETRIC: BiometricCapability = {
  available: false,
  primaryKind: "none",
  hasFace: false,
  hasFingerprint: false,
  label: "主密码",
};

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
  themePreset: ThemePreset;
  preventScreenCapture: boolean;
  biometric: BiometricCapability;
  biometricEnabled: boolean;
  /** 当前视图是否来自本机离线快照，及其上次联网同步时间。 */
  offlineSavedAt: number | null;
  /** 离线模式下展示的账号邮箱（来自本机缓存记录）。 */
  offlineEmail: string | null;

  bootstrap: () => Promise<void>;
  /** 离线模式下尝试恢复在线会话。 */
  retryConnection: () => Promise<void>;
  signIn: (serverUrl: string, email: string, password: string) => Promise<void>;
  sendOtp: (
    serverUrl: string,
    email: string,
    type: "sign-in" | "forget-password",
  ) => Promise<boolean>;
  signInWithOtp: (
    serverUrl: string,
    email: string,
    otp: string,
  ) => Promise<void>;
  resetPasswordWithOtp: (
    serverUrl: string,
    email: string,
    otp: string,
    newPassword: string,
  ) => Promise<boolean>;
  sendAccountEmailVerificationOtp: () => Promise<boolean>;
  verifyAccountEmail: (otp: string) => Promise<boolean>;
  changeLoginPassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<boolean>;
  resetAccountPasswordWithOtp: (
    otp: string,
    newPassword: string,
  ) => Promise<boolean>;
  signOut: () => Promise<void>;
  revokeAllSessions: () => Promise<void>;
  unlock: (
    masterPassword: string,
    options?: { enableBiometric?: boolean },
  ) => Promise<void>;
  unlockWithBiometrics: () => Promise<boolean>;
  setBiometricEnabled: (enabled: boolean) => Promise<void>;
  prepareSetup: (masterPassword: string) => Promise<void>;
  confirmSetup: (recoverySuffix: string) => Promise<void>;
  lock: () => Promise<void>;
  refresh: () => Promise<void>;
  apply: (intent: VaultIntent) => Promise<boolean>;
  reconcile: (retry: boolean) => Promise<void>;
  copySecret: (value: string, label: string) => Promise<void>;
  setIdleMinutes: (minutes: number) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setThemePreset: (preset: ThemePreset) => Promise<void>;
  setPreventScreenCapture: (enabled: boolean) => Promise<void>;
  handleAppBackground: () => void;
  handleAppForeground: () => Promise<void>;
  clearFeedback: () => void;
};

export const useMobileSession = create<MobileSessionState>((set, get) => {
  /** 清理账号对应的本机密文快照；未提供有效邮箱时清理最近使用账号的缓存。 */
  async function clearCachedSnapshot(email?: string | null) {
    const target = email?.trim()
      ? email
      : await mobileSnapshotCache.readLastEmail();
    if (!target) return;
    await mobileSnapshotCache.clear(target);
  }

  async function handleVaultError(error: unknown) {
    if (error instanceof MobileVaultError && error.code === "expired") {
      await clearSessionToken();
      await clearBiometricVaultKey();
      await clearCachedSnapshot(get().account?.user.email);
      await clearClipboardIfOwned();
      activeToken = null;
      vaultService?.setAccountEmail(null);
      vaultService?.lock();
      set({
        phase: "signed-out",
        account: null,
        vault: { kind: "locked" },
        biometricEnabled: false,
        busy: false,
        busyMessage: null,
        offlineSavedAt: null,
        offlineEmail: null,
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
      offlineSavedAt: vaultService?.snapshotStatus().offlineSavedAt ?? null,
      error: message,
    });
  }

  /**
   * 探测密码库初始状态（absent / locked）。
   * 会话已验证时，网络瞬断不应推翻已建立的登录态：仅在 401 expired 时上抛，
   * 其余临时网络异常回退为 locked，由解锁页发起真正读取。
   */
  async function inspectVaultSafely(): Promise<VaultView> {
    if (!vaultService) return { kind: "locked" };
    try {
      return await vaultService.inspect();
    } catch (error) {
      if (error instanceof MobileVaultError && error.code === "expired") {
        throw error;
      }
      return { kind: "locked" };
    }
  }

  /**
   * 密码 / 验证码登录共用的收尾流程：验证会话、持久化令牌、
   * 探测密码库并检测生物识别能力。
   */
  async function establishSession(
    normalizedUrl: string,
    result: { token?: string } | undefined,
  ) {
    if (!result?.token) {
      throw new Error("服务器未返回移动端会话令牌，请确认后端已升级。");
    }
    activeToken = result.token;
    const session = await authTransport?.getAccountSession();
    if (!session) {
      activeToken = null;
      throw new Error("无法读取账户会话，请重试。");
    }
    await Promise.all([
      saveServerUrl(normalizedUrl),
      saveSessionToken(result.token),
    ]);
    vaultService?.setAccountEmail(session.user.email);
    let nextVault: VaultView;
    let biometric: BiometricCapability;
    let biometricEnabled: boolean;
    try {
      [nextVault, biometric, biometricEnabled] = await Promise.all([
        inspectVaultSafely(),
        detectBiometricCapability(),
        isBiometricUnlockEnabled(),
      ]);
    } catch (error) {
      await clearSessionToken();
      activeToken = null;
      throw error;
    }
    set({
      phase: "signed-in",
      serverUrl: normalizedUrl,
      account: session,
      vault: nextVault,
      biometric,
      biometricEnabled: biometric.available && biometricEnabled,
      busy: false,
      busyMessage: null,
      error: null,
    });
  }

  /** 与当前会话一致且客户端已就绪则复用；否则初始化或切换到目标服务器地址。 */
  function ensureServerClients(rawServerUrl: string): string {
    const normalizedUrl = normalizeServerUrl(rawServerUrl);
    if (!authTransport || normalizedUrl !== get().serverUrl) {
      configureClients(normalizedUrl);
      set({ serverUrl: normalizedUrl });
    }
    return normalizedUrl;
  }

  function feedbackMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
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
    themePreset: DEFAULT_THEME_PRESET,
    preventScreenCapture: false,
    biometric: DEFAULT_BIOMETRIC,
    biometricEnabled: false,
    offlineSavedAt: null,
    offlineEmail: null,

    clearFeedback() {
      set({ error: null, notice: null });
    },

    async retryConnection() {
      const current = get();
      if (current.phase !== "offline" && current.offlineSavedAt === null) {
        return;
      }
      if (current.busy) return;
      // 密码库已解锁时不重建 vaultService（重建会锁定密码库、丢失解锁状态），
      // 改为直接并发检查会话并同步：成功则平滑升级回在线，失败保持离线。
      if (current.vault.kind === "open" && vaultService) {
        set({
          busy: true,
          busyMessage: "正在尝试恢复连接…",
          error: null,
          notice: null,
        });
        let session: AccountSession | null | undefined;
        let sessionTimedOut = false;
        let vaultOnline = false;
        let expired = false;
        let refreshError: unknown = null;
        await Promise.all([
          (async () => {
            try {
              session = await authTransport?.getAccountSession();
            } catch (error) {
              // 仅在拿到明确“无会话/未授权”响应时才判定被撤销；
              // 网络超时不等于会话失效。
              sessionTimedOut =
                error instanceof Error && error.message.includes("超时");
            }
          })(),
          (async () => {
            try {
              await vaultService?.refresh({ timeoutMs: 4000, retry: false });
              vaultOnline =
                vaultService?.snapshotStatus().offlineSavedAt === null;
            } catch (error) {
              refreshError = error;
              expired =
                error instanceof MobileVaultError && error.code === "expired";
            }
          })(),
        ]);
        const sessionRevoked =
          expired ||
          session === null ||
          (session === undefined && vaultOnline && !sessionTimedOut);
        if (sessionRevoked) {
          // 服务端会话已过期或被撤销：清理本机凭据与缓存并退回登录页。
          await clearSessionToken();
          await clearBiometricVaultKey();
          await clearCachedSnapshot(
            get().account?.user.email ?? get().offlineEmail,
          );
          await clearClipboardIfOwned();
          activeToken = null;
          vaultService.setAccountEmail(null);
          vaultService.lock();
          set({
            phase: "signed-out",
            account: null,
            vault: { kind: "locked" },
            biometricEnabled: false,
            busy: false,
            busyMessage: null,
            offlineSavedAt: null,
            offlineEmail: null,
            error: "登录状态已失效，请重新登录。",
          });
          return;
        }
        if (
          refreshError instanceof MobileVaultError &&
          refreshError.code === "locked"
        ) {
          set({
            phase: session ? "signed-in" : get().phase,
            account: session ?? get().account,
            vault: vaultService.view(),
            offlineSavedAt: vaultService.snapshotStatus().offlineSavedAt,
            offlineEmail: session ? null : get().offlineEmail,
            busy: false,
            busyMessage: null,
            error: refreshError.message,
          });
          return;
        }
        if (!session || !vaultOnline) {
          set({
            vault: vaultService.view(),
            busy: false,
            busyMessage: null,
            offlineSavedAt: vaultService.snapshotStatus().offlineSavedAt,
            error: "仍无法连接服务器，继续保持离线模式。",
          });
          return;
        }
        set({
          phase: "signed-in",
          account: session,
          vault: vaultService.view(),
          offlineSavedAt: null,
          offlineEmail: null,
          busy: false,
          busyMessage: null,
          error: null,
          notice: "已同步最新版本，已恢复在线连接。",
        });
        return;
      }
      await get().bootstrap();
    },

    async bootstrap() {
      set({ phase: "booting", error: null });
      const [persisted, biometric, biometricEnabled] = await Promise.all([
        loadPersistedConfig(),
        detectBiometricCapability(),
        isBiometricUnlockEnabled(),
      ]);
      activeToken = persisted.sessionToken;
      applySystemColorScheme(persisted.themeMode);
      setActiveThemePreset(persisted.themePreset);
      set({
        serverUrl: persisted.serverUrl,
        idleMinutes: persisted.idleMinutes,
        themeMode: persisted.themeMode,
        themePreset: persisted.themePreset,
        preventScreenCapture: persisted.preventScreenCapture,
        biometric,
        biometricEnabled: biometric.available && biometricEnabled,
      });
      if (!persisted.serverUrl || !persisted.sessionToken) {
        set({
          phase: "signed-out",
          account: null,
          vault: { kind: "locked" },
          offlineSavedAt: null,
          offlineEmail: null,
        });
        return;
      }
      configureClients(persisted.serverUrl);
      let session: AccountSession | null | undefined;
      try {
        session = await authTransport?.getAccountSession();
        if (!session) {
          await clearSessionToken();
          await clearBiometricVaultKey();
          await clearCachedSnapshot();
          activeToken = null;
          set({
            phase: "signed-out",
            account: null,
            vault: { kind: "locked" },
            biometricEnabled: false,
            offlineSavedAt: null,
            offlineEmail: null,
          });
          return;
        }
        vaultService?.setAccountEmail(session.user.email);
        const nextVault = await inspectVaultSafely();
        set({
          phase: "signed-in",
          account: session,
          vault: nextVault,
          error: null,
          offlineSavedAt: vaultService?.snapshotStatus().offlineSavedAt ?? null,
          offlineEmail: null,
        });
      } catch (error) {
        if (error instanceof MobileVaultError && error.code === "expired") {
          await clearSessionToken();
          await clearBiometricVaultKey();
          await clearCachedSnapshot(session?.user.email);
          activeToken = null;
          set({
            phase: "signed-out",
            account: null,
            vault: { kind: "locked" },
            biometricEnabled: false,
            offlineSavedAt: null,
            offlineEmail: null,
          });
          return;
        }
        // 断网启动：有可用的本机密文缓存时进入离线模式，解锁仍需主密码。
        // 缓存损坏（无法解析）则不进离线模式，按会话恢复失败处理。
        const cachedEmail = await mobileSnapshotCache.readLastEmail();
        const cached = cachedEmail
          ? await mobileSnapshotCache.read(cachedEmail)
          : null;
        if (cachedEmail && cached) {
          vaultService?.setAccountEmail(cachedEmail);
          set({
            phase: "offline",
            offlineEmail: cachedEmail,
            offlineSavedAt: cached.savedAt,
            vault: { kind: "locked" },
            busy: false,
            busyMessage: null,
            error: null,
            notice: null,
          });
          return;
        }
        const detail =
          error instanceof Error ? error.message : "无法连接到服务器";
        set({
          phase: "signed-out",
          account: null,
          vault: { kind: "locked" },
          error: `会话恢复失败：${detail}`,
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
        await establishSession(normalizedUrl, result);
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

    async sendOtp(rawServerUrl, email, type) {
      set({ error: null, notice: null });
      try {
        ensureServerClients(rawServerUrl);
        if (!authTransport) throw new Error("请先配置有效的服务器地址。");
        await authTransport.sendVerificationOtp(email.trim(), type);
        set({ notice: "验证码已发送，请查收邮箱。" });
        return true;
      } catch (error) {
        set({ error: feedbackMessage(error, "验证码发送失败，请稍后重试。") });
        return false;
      }
    },

    async signInWithOtp(rawServerUrl, email, otp) {
      set({
        busy: true,
        busyMessage: "正在验证登录…",
        error: null,
        notice: null,
      });
      try {
        const normalizedUrl = normalizeServerUrl(rawServerUrl);
        activeToken = null;
        configureClients(normalizedUrl);
        const result = await authTransport?.signInWithOtp(email.trim(), otp);
        await establishSession(normalizedUrl, result);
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

    async resetPasswordWithOtp(rawServerUrl, email, otp, newPassword) {
      set({
        busy: true,
        busyMessage: "正在重置登录密码…",
        error: null,
        notice: null,
      });
      try {
        ensureServerClients(rawServerUrl);
        if (!authTransport) throw new Error("请先配置有效的服务器地址。");
        await authTransport.resetPasswordWithOtp(
          email.trim(),
          otp,
          newPassword,
        );
        // 重置成功后服务端撤销该账户全部会话，清理本机残留凭据。
        await clearClipboardIfOwned();
        await clearSessionToken();
        await clearBiometricVaultKey();
        await clearCachedSnapshot(email.trim());
        activeToken = null;
        vaultService?.lock();
        set({
          biometricEnabled: false,
          busy: false,
          busyMessage: null,
          notice: "登录密码已重置，请使用新密码重新登录。",
        });
        return true;
      } catch (error) {
        set({
          busy: false,
          busyMessage: null,
          error: feedbackMessage(error, "密码重置失败，请稍后重试。"),
        });
        return false;
      }
    },

    async sendAccountEmailVerificationOtp() {
      const email = get().account?.user.email;
      if (!email) {
        set({ error: "登录状态已失效，请重新登录。" });
        return false;
      }
      set({ error: null, notice: null });
      try {
        await authTransport?.sendVerificationOtp(email, "email-verification");
        set({ notice: "验证码已发送，请查收邮箱。" });
        return true;
      } catch (error) {
        set({ error: feedbackMessage(error, "验证码发送失败，请稍后重试。") });
        return false;
      }
    },

    async verifyAccountEmail(otp) {
      set({ error: null, notice: null });
      try {
        await authTransport?.verifyEmailWithOtp(otp);
        const session = await authTransport?.getAccountSession();
        set({
          account: session ?? get().account,
          notice: "邮箱已完成验证。",
        });
        return true;
      } catch (error) {
        set({ error: feedbackMessage(error, "验证失败，请稍后重试。") });
        return false;
      }
    },

    async changeLoginPassword(currentPassword, newPassword) {
      set({ error: null, notice: null });
      try {
        const result = await authTransport?.changePassword(
          currentPassword,
          newPassword,
        );
        // 服务端签发新令牌时更新本机持久化，避免当前设备被意外退出。
        if (result?.token) {
          activeToken = result.token;
          await saveSessionToken(result.token);
        }
        set({ notice: "登录密码已更新，其他设备的会话已退出。" });
        return true;
      } catch (error) {
        set({ error: feedbackMessage(error, "密码更新失败，请重试。") });
        return false;
      }
    },

    async resetAccountPasswordWithOtp(otp, newPassword) {
      const email = get().account?.user.email;
      if (!email) {
        set({ error: "登录状态已失效，请重新登录。" });
        return false;
      }
      set({ error: null, notice: null });
      try {
        await authTransport?.resetPasswordWithOtp(email, otp, newPassword);
      } catch (error) {
        set({ error: feedbackMessage(error, "密码重置失败，请稍后重试。") });
        return false;
      }
      // 全部会话已被服务端撤销：清空本机令牌、生物识别与剪贴板，回到登录页。
      await clearClipboardIfOwned();
      await clearSessionToken();
      await clearBiometricVaultKey();
      await clearCachedSnapshot(email);
      activeToken = null;
      vaultService?.lock();
      set({
        phase: "signed-out",
        account: null,
        vault: { kind: "locked" },
        biometricEnabled: false,
        busy: false,
        busyMessage: null,
        notice: "登录密码已重置，所有设备已退出，请重新登录。",
        error: null,
      });
      return true;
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
      await clearBiometricVaultKey();
      await mobileSnapshotCache.clear(
        get().account?.user.email ?? get().offlineEmail ?? "",
      );
      activeToken = null;
      vaultService?.setAccountEmail(null);
      vaultService?.lock();
      set({
        phase: "signed-out",
        account: null,
        vault: { kind: "locked" },
        biometricEnabled: false,
        busy: false,
        busyMessage: null,
        offlineSavedAt: null,
        offlineEmail: null,
        notice: "已安全退出当前设备。",
      });
    },

    async revokeAllSessions() {
      set({ busy: true, busyMessage: "正在退出所有设备…", error: null });
      try {
        await authTransport?.revokeSessions();
        await clearClipboardIfOwned();
        await clearSessionToken();
        await clearBiometricVaultKey();
        await mobileSnapshotCache.clear(
          get().account?.user.email ?? get().offlineEmail ?? "",
        );
        activeToken = null;
        vaultService?.setAccountEmail(null);
        vaultService?.lock();
        set({
          phase: "signed-out",
          account: null,
          vault: { kind: "locked" },
          biometricEnabled: false,
          busy: false,
          busyMessage: null,
          offlineSavedAt: null,
          offlineEmail: null,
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

    async unlock(masterPassword, options) {
      if (!vaultService) return;
      set({
        busy: true,
        busyMessage: "正在派生密钥并解密密码库…",
        error: null,
        notice: null,
      });
      try {
        const nextVault = await vaultService.unlock(
          masterPassword,
          get().phase === "offline" ? { preferCache: true } : undefined,
        );
        let biometricEnabled = get().biometricEnabled;
        const shouldSaveBiometric =
          get().biometric.available &&
          (options?.enableBiometric ?? biometricEnabled);
        if (shouldSaveBiometric && nextVault.kind === "open") {
          const exported = vaultService.exportActiveVaultKey();
          // 离线解锁时 account 为空，生物识别凭据需绑定离线账号邮箱。
          const email = get().account?.user.email ?? get().offlineEmail;
          if (exported && email) {
            try {
              await saveBiometricVaultKey({ ...exported, accountEmail: email });
              biometricEnabled = true;
            } finally {
              exported.vaultKey.fill(0);
            }
          }
        }
        set({
          vault: nextVault,
          biometricEnabled,
          busy: false,
          busyMessage: null,
          error: null,
          offlineSavedAt: vaultService?.snapshotStatus().offlineSavedAt ?? null,
        });
      } catch (error) {
        await handleVaultError(error);
      }
    },

    async unlockWithBiometrics() {
      if (!vaultService) return false;
      const state = get();
      const email = state.account?.user.email ?? state.offlineEmail ?? "";
      if (!email || !state.biometric.available || !state.biometricEnabled) {
        return false;
      }
      set({
        busy: true,
        busyMessage: `正在使用${state.biometric.label}验证…`,
        error: null,
        notice: null,
      });
      try {
        const auth = await authenticateAndReadVaultKey(state.biometric, email);
        if (auth.status === "cancelled") {
          set({ busy: false, busyMessage: null });
          return false;
        }
        if (auth.status === "unavailable") {
          set({
            busy: false,
            busyMessage: null,
            biometricEnabled: await isBiometricUnlockEnabled(),
            error: auth.reason,
          });
          return false;
        }
        set({ busyMessage: "正在同步并解密密码库…" });
        try {
          const nextVault = await vaultService.unlockWithVaultKey(
            {
              vaultKey: auth.vaultKey,
              vaultId: auth.vaultId,
              keyRevision: auth.keyRevision,
              generationId: auth.generationId,
            },
            get().phase === "offline" ? { preferCache: true } : undefined,
          );
          set({
            vault: nextVault,
            busy: false,
            busyMessage: null,
            error: null,
            offlineSavedAt:
              vaultService?.snapshotStatus().offlineSavedAt ?? null,
          });
          return true;
        } finally {
          auth.vaultKey.fill(0);
        }
      } catch (error) {
        if (error instanceof MobileVaultError && error.code === "invalid") {
          await clearBiometricVaultKey();
          set({ biometricEnabled: false });
        }
        await handleVaultError(error);
        return false;
      }
    },

    async setBiometricEnabled(enabled) {
      if (!enabled) {
        await clearBiometricVaultKey();
        set({
          biometricEnabled: false,
          notice: `已关闭${get().biometric.label}快速解锁。`,
        });
        return;
      }
      const biometric = await detectBiometricCapability();
      if (!biometric.available) {
        set({
          biometric,
          biometricEnabled: false,
          error: "当前设备未启用面容 ID 或指纹识别，请先在系统设置中录入。",
        });
        return;
      }
      const exported = vaultService?.exportActiveVaultKey();
      const email = get().account?.user.email;
      if (!exported || !email) {
        set({
          biometric,
          error: "请先使用主密码解锁密码库，再开启生物识别快速解锁。",
        });
        return;
      }
      try {
        await saveBiometricVaultKey({ ...exported, accountEmail: email });
        set({
          biometric,
          biometricEnabled: true,
          notice: `已开启${biometric.label}快速解锁（优先人脸，其次指纹）。`,
        });
      } finally {
        exported.vaultKey.fill(0);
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
      if (!vaultService || get().busy) return;
      set({ busy: true, busyMessage: "正在同步…", error: null, notice: null });
      try {
        const nextVault = await vaultService.refresh();
        const nextOfflineSavedAt =
          vaultService?.snapshotStatus().offlineSavedAt ?? null;
        const online = nextOfflineSavedAt === null;
        set({
          vault: nextVault,
          busy: false,
          busyMessage: null,
          offlineSavedAt: nextOfflineSavedAt,
          // 只有真正联网同步成功才提示“已同步”；断网保留本机内容时如实提示。
          notice: online
            ? "已同步最新版本。"
            : "网络不可用，当前显示本机内容。",
        });
        // 原本处于离线模式且本次真正联网同步成功：平滑升级回在线会话。
        if (online && get().phase === "offline") {
          try {
            const session = await authTransport?.getAccountSession();
            if (session) {
              set({
                phase: "signed-in",
                account: session,
                offlineEmail: null,
              });
            }
          } catch {
            // 会话仍未可用：保持离线展示，下次刷新再尝试升级。
          }
        }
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
          offlineSavedAt: vaultService?.snapshotStatus().offlineSavedAt ?? null,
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
      applySystemColorScheme(mode);
      await saveThemeMode(mode);
      set({ themeMode: mode });
    },

    async setThemePreset(preset) {
      setActiveThemePreset(preset);
      await saveThemePreset(preset);
      set({ themePreset: preset });
    },

    async setPreventScreenCapture(enabled) {
      await savePreventScreenCapture(enabled);
      set({ preventScreenCapture: enabled });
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
