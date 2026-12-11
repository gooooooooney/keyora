import * as SecureStore from "expo-secure-store";
import {
  DEFAULT_THEME_PRESET,
  type ThemeMode,
  type ThemePreset,
} from "../theme";

const KEYS = {
  serverUrl: "keyora.server_url",
  sessionToken: "keyora.session_token",
  idleMinutes: "keyora.idle_minutes",
  themeMode: "keyora.theme_mode",
  themePreset: "keyora.theme_preset",
  preventScreenCapture: "keyora.prevent_screen_capture",
} as const;

const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const DEFAULT_IDLE_MINUTES = 5;
export const IDLE_MINUTE_OPTIONS = [1, 3, 5, 10, 15, 30] as const;

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("请输入 Keyora 服务器地址。");
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("服务器地址格式不正确，例如 https://keyora.example.com。");
  }
  const isLocal =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname.endsWith(".local") ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname);
  if (
    parsed.protocol !== "https:" &&
    !(parsed.protocol === "http:" && isLocal)
  ) {
    throw new Error("正式环境服务器地址必须使用 https:// 协议。");
  }
  return parsed.origin;
}

export async function loadPersistedConfig(): Promise<{
  serverUrl: string;
  sessionToken: string | null;
  idleMinutes: number;
  themeMode: ThemeMode;
  themePreset: ThemePreset;
  preventScreenCapture: boolean;
}> {
  const [
    serverUrl,
    sessionToken,
    rawIdle,
    rawTheme,
    rawPreset,
    rawScreenCapture,
  ] = await Promise.all([
    SecureStore.getItemAsync(KEYS.serverUrl),
    SecureStore.getItemAsync(KEYS.sessionToken),
    SecureStore.getItemAsync(KEYS.idleMinutes),
    SecureStore.getItemAsync(KEYS.themeMode),
    SecureStore.getItemAsync(KEYS.themePreset),
    SecureStore.getItemAsync(KEYS.preventScreenCapture),
  ]);
  const parsedIdle = Number(rawIdle);
  const idleMinutes =
    Number.isInteger(parsedIdle) && parsedIdle >= 1 && parsedIdle <= 60
      ? parsedIdle
      : DEFAULT_IDLE_MINUTES;
  const themeMode: ThemeMode =
    rawTheme === "light" || rawTheme === "dark" || rawTheme === "system"
      ? rawTheme
      : "system";
  const themePreset: ThemePreset =
    rawPreset === "emerald" ||
    rawPreset === "quantum" ||
    rawPreset === "titanium" ||
    rawPreset === "amber"
      ? rawPreset
      : DEFAULT_THEME_PRESET;
  return {
    serverUrl: serverUrl ?? "",
    sessionToken: sessionToken ?? null,
    idleMinutes,
    themeMode,
    themePreset,
    preventScreenCapture: rawScreenCapture === "1",
  };
}

export async function saveServerUrl(url: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.serverUrl, url, STORE_OPTIONS);
}

export async function saveSessionToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.sessionToken, token, STORE_OPTIONS);
}

export async function clearSessionToken(): Promise<void> {
  await SecureStore.deleteItemAsync(KEYS.sessionToken);
}

export async function saveIdleMinutes(minutes: number): Promise<void> {
  await SecureStore.setItemAsync(
    KEYS.idleMinutes,
    String(minutes),
    STORE_OPTIONS,
  );
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  await SecureStore.setItemAsync(KEYS.themeMode, mode, STORE_OPTIONS);
}

export async function saveThemePreset(preset: ThemePreset): Promise<void> {
  await SecureStore.setItemAsync(KEYS.themePreset, preset, STORE_OPTIONS);
}

export async function savePreventScreenCapture(
  enabled: boolean,
): Promise<void> {
  await SecureStore.setItemAsync(
    KEYS.preventScreenCapture,
    enabled ? "1" : "0",
    STORE_OPTIONS,
  );
}
