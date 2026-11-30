import { decodeBase64Url, encodeBase64Url } from "@keyora/core/crypto/encoding";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

export type BiometricKind = "face" | "fingerprint" | "biometric" | "none";

export type BiometricCapability = {
  available: boolean;
  primaryKind: BiometricKind;
  hasFace: boolean;
  hasFingerprint: boolean;
  label: string;
};

export type StoredBiometricVaultKey = {
  vaultKeyBase64Url: string;
  vaultId: string;
  keyRevision: number;
  generationId: string;
  accountEmail: string;
};

const BIOMETRIC_KEY_ITEM = "keyora.biometric_vault_key_v1";
const BIOMETRIC_ENABLED_ITEM = "keyora.biometric_enabled_v1";
const BIOMETRIC_SERVICE = "keyora.biometric";

function baseStoreOptions(): SecureStore.SecureStoreOptions {
  return {
    keychainService: BIOMETRIC_SERVICE,
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  };
}

export function biometricLabel(kind: BiometricKind): string {
  switch (kind) {
    case "face":
      return Platform.OS === "ios" ? "面容 ID" : "人脸解锁";
    case "fingerprint":
      return Platform.OS === "ios" ? "触控 ID" : "指纹解锁";
    case "biometric":
      return "生物识别";
    default:
      return "主密码";
  }
}

/**
 * Detect hardware biometric support with explicit priority:
 * Face ID / Facial Recognition > Fingerprint / Touch ID > Other Biometric > None.
 */
export async function detectBiometricCapability(): Promise<BiometricCapability> {
  try {
    const [hasHardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    if (!hasHardware || !enrolled) {
      return {
        available: false,
        primaryKind: "none",
        hasFace: false,
        hasFingerprint: false,
        label: biometricLabel("none"),
      };
    }
    const hasFace = types.includes(
      LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION,
    );
    const hasFingerprint = types.includes(
      LocalAuthentication.AuthenticationType.FINGERPRINT,
    );
    const primaryKind: BiometricKind = hasFace
      ? "face"
      : hasFingerprint
        ? "fingerprint"
        : types.length > 0
          ? "biometric"
          : "none";
    return {
      available: primaryKind !== "none",
      primaryKind,
      hasFace,
      hasFingerprint,
      label: biometricLabel(primaryKind),
    };
  } catch {
    return {
      available: false,
      primaryKind: "none",
      hasFace: false,
      hasFingerprint: false,
      label: biometricLabel("none"),
    };
  }
}

export async function isBiometricUnlockEnabled(): Promise<boolean> {
  try {
    const flag = await SecureStore.getItemAsync(
      BIOMETRIC_ENABLED_ITEM,
      baseStoreOptions(),
    );
    return flag === "1";
  } catch {
    return false;
  }
}

/**
 * Save unwrapped 32-byte vault key (bound to vaultId/keyRevision/generationId)
 * in device-only Keychain / Android Keystore. Master password is NEVER stored.
 */
export async function saveBiometricVaultKey(input: {
  vaultKey: Uint8Array;
  vaultId: string;
  keyRevision: number;
  generationId: string;
  accountEmail: string;
}): Promise<void> {
  if (input.vaultKey.length !== 32) {
    throw new TypeError("Vault key must be 32 bytes.");
  }
  const payload: StoredBiometricVaultKey = {
    vaultKeyBase64Url: encodeBase64Url(input.vaultKey),
    vaultId: input.vaultId,
    keyRevision: input.keyRevision,
    generationId: input.generationId,
    accountEmail: input.accountEmail,
  };
  const serialized = JSON.stringify(payload);
  await SecureStore.setItemAsync(
    BIOMETRIC_KEY_ITEM,
    serialized,
    baseStoreOptions(),
  );
  await SecureStore.setItemAsync(
    BIOMETRIC_ENABLED_ITEM,
    "1",
    baseStoreOptions(),
  );
}

export async function clearBiometricVaultKey(): Promise<void> {
  await Promise.allSettled([
    SecureStore.deleteItemAsync(BIOMETRIC_KEY_ITEM, baseStoreOptions()),
    SecureStore.deleteItemAsync(BIOMETRIC_ENABLED_ITEM, baseStoreOptions()),
  ]);
}

/**
 * Authenticate via Face ID (preferred) or Fingerprint and return the stored
 * 32-byte vault key bound to the current account. Returns null if cancelled
 * or unavailable so caller cleanly falls back to master password input.
 */
export async function authenticateAndReadVaultKey(
  capability: BiometricCapability,
  expectedEmail: string,
): Promise<
  | {
      status: "ok";
      vaultKey: Uint8Array;
      vaultId: string;
      keyRevision: number;
      generationId: string;
    }
  | { status: "cancelled" }
  | { status: "unavailable"; reason: string }
> {
  if (!capability.available) {
    return {
      status: "unavailable",
      reason: "设备未开启生物识别，请使用主密码解锁。",
    };
  }
  const enabled = await isBiometricUnlockEnabled();
  if (!enabled) {
    return {
      status: "unavailable",
      reason: "尚未开启生物识别快速解锁，请先用主密码解锁。",
    };
  }

  const promptTitle = `使用${capability.label}解锁 Keyora 密码库`;
  const baseOptions: LocalAuthentication.LocalAuthenticationOptions = {
    promptMessage: promptTitle,
    promptSubtitle:
      capability.hasFace && capability.hasFingerprint
        ? "优先使用人脸识别，也支持指纹验证"
        : undefined,
    cancelLabel: "改用主密码",
    fallbackLabel: "改用主密码",
    disableDeviceFallback: true,
    // On Android: allow weak/strong so both Face Unlock and Fingerprint work smoothly;
    // when face is absent or fails, Android BiometricPrompt lets the user use Fingerprint.
    biometricsSecurityLevel: capability.hasFace ? "weak" : "strong",
  };

  let authResult = await LocalAuthentication.authenticateAsync(baseOptions);

  // Expo Go on iOS omits NSFaceIDUsageDescription in its own Info.plist, causing
  // `missing_usage_description` when disableDeviceFallback is true.
  // Automatically fall back to device passcode inside Expo Go so quick-unlock still works;
  // standalone/dev builds (expo run:ios / eas build) use app.json's NSFaceIDUsageDescription directly.
  if (
    !authResult.success &&
    String(authResult.error) === "missing_usage_description"
  ) {
    authResult = await LocalAuthentication.authenticateAsync({
      ...baseOptions,
      promptMessage: "Expo Go 不含面容 ID 权限，使用本机锁屏密码快速解锁",
      disableDeviceFallback: false,
    });
  }

  if (!authResult.success) {
    if (
      authResult.error === "user_cancel" ||
      authResult.error === "app_cancel" ||
      authResult.error === "system_cancel" ||
      authResult.error === "user_fallback"
    ) {
      return { status: "cancelled" };
    }
    if (String(authResult.error) === "missing_usage_description") {
      return {
        status: "unavailable",
        reason:
          "当前运行在 Expo Go 中（其自带壳应用缺少面容 ID 权限），请打独立安装包（pnpm mobile:ios 或 EAS Build）体验原生面容 ID，或先用主密码解锁。",
      };
    }
    return {
      status: "unavailable",
      reason: `${capability.label}验证未通过（${authResult.error}），请改用主密码解锁。`,
    };
  }

  const raw = await SecureStore.getItemAsync(
    BIOMETRIC_KEY_ITEM,
    baseStoreOptions(),
  );
  if (!raw) {
    await clearBiometricVaultKey();
    return {
      status: "unavailable",
      reason: "本地快速解锁凭据已失效，请使用主密码重新解锁。",
    };
  }

  try {
    const parsed = JSON.parse(raw) as Partial<StoredBiometricVaultKey>;
    if (
      typeof parsed.vaultKeyBase64Url !== "string" ||
      typeof parsed.vaultId !== "string" ||
      typeof parsed.keyRevision !== "number" ||
      typeof parsed.generationId !== "string" ||
      parsed.accountEmail !== expectedEmail
    ) {
      await clearBiometricVaultKey();
      return {
        status: "unavailable",
        reason: "本地快速解锁凭据与当前账户不匹配，请使用主密码解锁。",
      };
    }
    const vaultKey = decodeBase64Url(parsed.vaultKeyBase64Url);
    if (vaultKey.length !== 32) {
      await clearBiometricVaultKey();
      return {
        status: "unavailable",
        reason: "本地快速解锁密钥无效，请使用主密码解锁。",
      };
    }
    return {
      status: "ok",
      vaultKey,
      vaultId: parsed.vaultId,
      keyRevision: parsed.keyRevision,
      generationId: parsed.generationId,
    };
  } catch {
    await clearBiometricVaultKey();
    return {
      status: "unavailable",
      reason: "本地快速解锁凭据损坏，请使用主密码解锁。",
    };
  }
}
