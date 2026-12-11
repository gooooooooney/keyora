import { create } from "zustand";
import {
  decryptAesGcm,
  encryptAesGcm,
  randomBytes,
} from "../../core/crypto/aead";
import {
  type BiometricEnvelope,
  type BiometricMode,
  biometricEnvelopeSchema,
} from "../../core/crypto/biometric";
import {
  asArrayBuffer,
  decodeBase64Url,
  decodeUtf8,
  encodeBase64Url,
  encodeUtf8,
} from "../../core/crypto/encoding";

export type BiometricPlatform =
  | "macos"
  | "ios"
  | "windows"
  | "android"
  | "other";

export type WebBiometricCapability = {
  available: boolean;
  label: string;
  platform: BiometricPlatform;
  reason?: string;
};

export type StoredWebBiometricRecord = {
  accountEmail: string;
  envelope: BiometricEnvelope;
  transports: AuthenticatorTransport[];
  prfSalt?: string;
  uvKey?: CryptoKey;
  uvKeyNonce?: string;
  uvWrappedSecret?: string;
  createdAt: number;
};

export type BiometricStorage = {
  get(accountEmail: string): Promise<StoredWebBiometricRecord | null>;
  set(record: StoredWebBiometricRecord): Promise<void>;
  delete(accountEmail: string): Promise<void>;
};

export type WebBiometricEnv = {
  isSecureContext: boolean;
  hostname: string;
  origin: string;
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  credentials?: Pick<CredentialsContainer, "create" | "get">;
  isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
};

type PrfExtensionInput = {
  prf?: {
    eval?: {
      first: BufferSource;
    };
  };
};

type PrfExtensionOutput = {
  prf?: {
    enabled?: boolean;
    results?: {
      first?: ArrayBuffer;
    };
  };
};

const DB_NAME = "keyora-web-biometric-v1";
const STORE_NAME = "credentials";
const OPT_OUT_STORAGE_KEY = "keyora-biometric-opt-out";
const VALID_TRANSPORTS = new Set<AuthenticatorTransport>([
  "ble",
  "hybrid",
  "internal",
  "nfc",
  "usb",
]);

export function isBiometricOptedOut(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(OPT_OUT_STORAGE_KEY) === "1"
    );
  } catch {
    return false;
  }
}

export function setBiometricOptedOut(optedOut: boolean): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (optedOut) localStorage.setItem(OPT_OUT_STORAGE_KEY, "1");
    else localStorage.removeItem(OPT_OUT_STORAGE_KEY);
  } catch {
    // ignore storage restrictions
  }
}

export function normalizeAccountEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function resolveRpId(hostname: string): string | undefined {
  const trimmed = hostname.trim().toLowerCase();
  if (!trimmed) return undefined;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(trimmed)) return undefined;
  if (trimmed.includes(":")) return undefined;
  return trimmed;
}

export function detectBiometricPlatform(info: {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
}): { platform: BiometricPlatform; label: string } {
  const ua = info.userAgent;
  const plat = info.platform;
  if (
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Mac/i.test(plat) && info.maxTouchPoints > 1)
  ) {
    return { platform: "ios", label: "面容 ID / 触控 ID" };
  }
  if (/Mac/i.test(plat) || /Macintosh|Mac OS X/i.test(ua)) {
    return { platform: "macos", label: "触控 ID" };
  }
  if (/Win/i.test(plat) || /Windows/i.test(ua)) {
    return { platform: "windows", label: "Windows Hello" };
  }
  if (/Android/i.test(ua)) {
    return { platform: "android", label: "指纹 / 生物识别" };
  }
  return { platform: "other", label: "本机生物识别" };
}

function browserEnv(): WebBiometricEnv {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      isSecureContext: false,
      hostname: "",
      origin: "",
      userAgent: "",
      platform: "",
      maxTouchPoints: 0,
    };
  }
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  return {
    isSecureContext: window.isSecureContext,
    hostname: window.location.hostname,
    origin: window.location.origin,
    userAgent: navigator.userAgent,
    platform: nav.userAgentData?.platform || navigator.platform || "",
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    credentials: navigator.credentials,
    isUserVerifyingPlatformAuthenticatorAvailable:
      typeof PublicKeyCredential !== "undefined" &&
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable ===
        "function"
        ? () =>
            PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        : undefined,
  };
}

export async function detectWebBiometricCapability(
  env: WebBiometricEnv = browserEnv(),
): Promise<WebBiometricCapability> {
  const { platform, label } = detectBiometricPlatform(env);
  if (!env.isSecureContext) {
    return {
      available: false,
      platform,
      label,
      reason: "需要 HTTPS 安全连接（或 localhost）才能使用指纹或生物识别解锁。",
    };
  }
  if (!env.credentials || !env.isUserVerifyingPlatformAuthenticatorAvailable) {
    return {
      available: false,
      platform,
      label,
      reason: "当前浏览器不支持本机生物识别（WebAuthn）。",
    };
  }
  try {
    const available = await env.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!available) {
      return {
        available: false,
        platform,
        label,
        reason: `当前设备未检测到可用的${label}或系统生物识别功能。`,
      };
    }
    return { available: true, platform, label };
  } catch {
    return {
      available: false,
      platform,
      label,
      reason: `无法检测当前设备的${label}支持状态。`,
    };
  }
}

function openBiometricDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "accountEmail" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function parseStoredRecord(raw: unknown): StoredWebBiometricRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<StoredWebBiometricRecord>;
  if (typeof candidate.accountEmail !== "string") return null;
  const parsedEnvelope = biometricEnvelopeSchema.safeParse(candidate.envelope);
  if (!parsedEnvelope.success) return null;
  const envelope = parsedEnvelope.data;
  if (normalizeAccountEmail(candidate.accountEmail) !== envelope.accountEmail)
    return null;
  const transports = Array.isArray(candidate.transports)
    ? candidate.transports.filter((item): item is AuthenticatorTransport =>
        VALID_TRANSPORTS.has(item),
      )
    : [];
  if (envelope.mode === "webauthn-prf") {
    if (typeof candidate.prfSalt !== "string" || candidate.prfSalt.length === 0)
      return null;
  } else if (
    !candidate.uvKey ||
    typeof candidate.uvKeyNonce !== "string" ||
    typeof candidate.uvWrappedSecret !== "string"
  ) {
    return null;
  }
  return {
    accountEmail: envelope.accountEmail,
    envelope,
    transports: transports.length > 0 ? transports : ["internal"],
    prfSalt: candidate.prfSalt,
    uvKey: candidate.uvKey,
    uvKeyNonce: candidate.uvKeyNonce,
    uvWrappedSecret: candidate.uvWrappedSecret,
    createdAt:
      typeof candidate.createdAt === "number" ? candidate.createdAt : 0,
  };
}

export function createIndexedDbBiometricStorage(): BiometricStorage {
  return {
    async get(accountEmail) {
      const normalized = normalizeAccountEmail(accountEmail);
      const db = await openBiometricDatabase();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readonly");
          const request = tx.objectStore(STORE_NAME).get(normalized);
          request.onsuccess = () => {
            db.close();
            resolve(parseStoredRecord(request.result));
          };
          request.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      });
    },
    async set(record) {
      const db = await openBiometricDatabase();
      if (!db) throw new Error("浏览器本地安全存储不可用。");
      return new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).put({
            ...record,
            accountEmail: normalizeAccountEmail(record.accountEmail),
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(new Error("保存生物识别配置失败。"));
          };
          tx.onabort = () => {
            db.close();
            reject(new Error("保存生物识别配置被中断。"));
          };
        } catch (error) {
          db.close();
          reject(error);
        }
      });
    },
    async delete(accountEmail) {
      const normalized = normalizeAccountEmail(accountEmail);
      const db = await openBiometricDatabase();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).delete(normalized);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      });
    },
  };
}

export const defaultBiometricStorage = createIndexedDbBiometricStorage();

function uvKeyAad(accountEmail: string, credentialId: string): Uint8Array {
  return encodeUtf8(
    JSON.stringify([
      "keyora-web-uv-key",
      1,
      normalizeAccountEmail(accountEmail),
      credentialId,
    ]),
  );
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", asArrayBuffer(bytes)),
  );
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function isUserCancelledError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  return name === "NotAllowedError" || name === "AbortError";
}

function isUnsupportedExtensionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  return name === "NotSupportedError" || name === "TypeError";
}

function isCredentialMissingError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  return (
    name === "InvalidStateError" ||
    name === "NotFoundError" ||
    name === "UnknownError"
  );
}

function extractPrfFirst(credential: PublicKeyCredential): Uint8Array | null {
  if (typeof credential.getClientExtensionResults !== "function") return null;
  const extensions =
    credential.getClientExtensionResults() as PrfExtensionOutput;
  const first = extensions.prf?.results?.first;
  if (!(first instanceof ArrayBuffer) || first.byteLength < 32) return null;
  return new Uint8Array(first.slice(0, 32));
}

function extractTransports(
  credential: PublicKeyCredential,
): AuthenticatorTransport[] {
  const response =
    credential.response as Partial<AuthenticatorAttestationResponse>;
  if (typeof response.getTransports !== "function") return ["internal"];
  try {
    const list = response
      .getTransports()
      .filter((item): item is AuthenticatorTransport =>
        VALID_TRANSPORTS.has(item as AuthenticatorTransport),
      );
    return list.length > 0 ? list : ["internal"];
  } catch {
    return ["internal"];
  }
}

async function verifyAssertionResponse(input: {
  assertion: PublicKeyCredential;
  expectedChallenge: Uint8Array;
  expectedOrigin: string;
  expectedRpId: string;
}): Promise<boolean> {
  const response = input.assertion
    .response as Partial<AuthenticatorAssertionResponse>;
  if (
    !(response.clientDataJSON instanceof ArrayBuffer) ||
    !(response.authenticatorData instanceof ArrayBuffer)
  ) {
    return false;
  }
  try {
    const clientData = JSON.parse(
      decodeUtf8(new Uint8Array(response.clientDataJSON)),
    ) as { type?: unknown; challenge?: unknown; origin?: unknown };
    if (
      clientData.type !== "webauthn.get" ||
      clientData.challenge !== encodeBase64Url(input.expectedChallenge) ||
      (input.expectedOrigin && clientData.origin !== input.expectedOrigin)
    ) {
      return false;
    }
  } catch {
    return false;
  }
  const authData = new Uint8Array(response.authenticatorData);
  if (authData.length < 37) return false;
  const flags = authData[32] ?? 0;
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  if (!userPresent || !userVerified) return false;
  if (input.expectedRpId) {
    const expectedHash = await sha256(encodeUtf8(input.expectedRpId));
    if (!bytesEqual(authData.subarray(0, 32), expectedHash)) return false;
  }
  return true;
}

export type BiometricEnrollmentDraft =
  | {
      status: "ok";
      mode: BiometricMode;
      credentialId: string;
      transports: AuthenticatorTransport[];
      wrappingSecret: Uint8Array;
      prfSalt?: string;
      uvKey?: CryptoKey;
      uvKeyNonce?: string;
      uvWrappedSecret?: string;
    }
  | { status: "cancelled" }
  | { status: "error"; reason: string };

export async function createWebBiometricCredential(
  accountEmail: string,
  env: WebBiometricEnv = browserEnv(),
): Promise<BiometricEnrollmentDraft> {
  if (!env.isSecureContext || !env.credentials) {
    return {
      status: "error",
      reason: "当前浏览器环境不支持本机生物识别。",
    };
  }
  const normalizedEmail = normalizeAccountEmail(accountEmail);
  const rpId = resolveRpId(env.hostname);
  const userId = await sha256(
    encodeUtf8(`keyora:biometric-user:${normalizedEmail}`),
  );
  const challenge = randomBytes(32);
  const prfSalt = randomBytes(32);

  const basePublicKey: PublicKeyCredentialCreationOptions = {
    challenge: asArrayBuffer(challenge),
    rp: rpId ? { name: "Keyora", id: rpId } : { name: "Keyora" },
    user: {
      id: asArrayBuffer(userId),
      name: normalizedEmail,
      displayName: normalizedEmail,
    },
    pubKeyCredParams: [
      { type: "public-key", alg: -7 },
      { type: "public-key", alg: -257 },
    ],
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "required",
      residentKey: "preferred",
    },
    attestation: "none",
    timeout: 60000,
  };

  let created: Credential | null = null;
  try {
    created = await env.credentials.create({
      publicKey: {
        ...basePublicKey,
        extensions: {
          prf: { eval: { first: asArrayBuffer(prfSalt) } },
        } as PrfExtensionInput as AuthenticationExtensionsClientInputs,
      },
    });
  } catch (error) {
    if (isUserCancelledError(error)) return { status: "cancelled" };
    if (isUnsupportedExtensionError(error)) {
      try {
        created = await env.credentials.create({ publicKey: basePublicKey });
      } catch (retryError) {
        if (isUserCancelledError(retryError)) return { status: "cancelled" };
        return {
          status: "error",
          reason: "无法创建本机生物识别凭据，请检查设备权限后重试。",
        };
      }
    } else {
      return {
        status: "error",
        reason: "无法创建本机生物识别凭据，请检查设备权限后重试。",
      };
    }
  }

  if (created?.type !== "public-key") {
    return {
      status: "error",
      reason: "未获取到有效的本机生物识别凭据。",
    };
  }

  const publicKeyCredential = created as PublicKeyCredential;
  const credentialId = encodeBase64Url(
    new Uint8Array(publicKeyCredential.rawId),
  );
  const transports = extractTransports(publicKeyCredential);

  let prfSecret = extractPrfFirst(publicKeyCredential);
  if (!prfSecret) {
    const ext =
      typeof publicKeyCredential.getClientExtensionResults === "function"
        ? (publicKeyCredential.getClientExtensionResults() as PrfExtensionOutput)
        : undefined;
    if (ext?.prf?.enabled) {
      try {
        const evalChallenge = randomBytes(32);
        const assertion = await env.credentials.get({
          publicKey: {
            challenge: asArrayBuffer(evalChallenge),
            ...(rpId ? { rpId } : {}),
            allowCredentials: [
              {
                type: "public-key",
                id: publicKeyCredential.rawId,
                transports,
              },
            ],
            userVerification: "required",
            timeout: 60000,
            extensions: {
              prf: { eval: { first: asArrayBuffer(prfSalt) } },
            } as PrfExtensionInput as AuthenticationExtensionsClientInputs,
          },
        });
        if (assertion && assertion.type === "public-key") {
          const pkAssertion = assertion as PublicKeyCredential;
          const valid = await verifyAssertionResponse({
            assertion: pkAssertion,
            expectedChallenge: evalChallenge,
            expectedOrigin: env.origin,
            expectedRpId: rpId ?? env.hostname,
          });
          if (valid) prfSecret = extractPrfFirst(pkAssertion);
        }
      } catch (error) {
        if (isUserCancelledError(error)) return { status: "cancelled" };
      }
    }
  }

  if (prfSecret) {
    return {
      status: "ok",
      mode: "webauthn-prf",
      credentialId,
      transports,
      wrappingSecret: prfSecret,
      prfSalt: encodeBase64Url(prfSalt),
    };
  }

  // Fallback for platform authenticators that verify Touch ID / UV without WebAuthn PRF:
  // wrap a random 32-byte secret with a non-extractable WebCrypto AES-GCM key in IndexedDB,
  // gated behind a strict WebAuthn userVerification="required" assertion.
  const uvKey = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const wrappingSecret = randomBytes(32);
  const uvKeyNonce = randomBytes(12);
  const uvWrapped = await encryptAesGcm(
    uvKey,
    wrappingSecret,
    uvKeyNonce,
    uvKeyAad(normalizedEmail, credentialId),
  );
  return {
    status: "ok",
    mode: "webauthn-uv-key",
    credentialId,
    transports,
    wrappingSecret,
    uvKey,
    uvKeyNonce: encodeBase64Url(uvKeyNonce),
    uvWrappedSecret: encodeBase64Url(uvWrapped),
  };
}

export type BiometricVerificationResult =
  | {
      status: "ok";
      envelope: BiometricEnvelope;
      wrappingSecret: Uint8Array;
    }
  | { status: "cancelled" }
  | { status: "invalid"; reason: string }
  | { status: "error"; reason: string };

export async function verifyWebBiometricCredential(
  record: StoredWebBiometricRecord,
  env: WebBiometricEnv = browserEnv(),
): Promise<BiometricVerificationResult> {
  if (!env.isSecureContext || !env.credentials) {
    return {
      status: "error",
      reason: "当前浏览器环境不支持本机生物识别，请使用主密码解锁。",
    };
  }
  const rpId = resolveRpId(env.hostname);
  const challenge = randomBytes(32);
  const credentialIdBytes = decodeBase64Url(record.envelope.credentialId);
  const transports: AuthenticatorTransport[] =
    record.transports.length > 0 ? record.transports : ["internal"];

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: asArrayBuffer(challenge),
    ...(rpId ? { rpId } : {}),
    allowCredentials: [
      {
        type: "public-key",
        id: asArrayBuffer(credentialIdBytes),
        transports,
      },
    ],
    userVerification: "required",
    timeout: 60000,
    ...(record.envelope.mode === "webauthn-prf" && record.prfSalt
      ? {
          extensions: {
            prf: {
              eval: {
                first: asArrayBuffer(decodeBase64Url(record.prfSalt)),
              },
            },
          } as PrfExtensionInput as AuthenticationExtensionsClientInputs,
        }
      : {}),
  };

  let assertion: Credential | null = null;
  try {
    assertion = await env.credentials.get({ publicKey });
  } catch (error) {
    if (isUserCancelledError(error)) return { status: "cancelled" };
    if (isCredentialMissingError(error)) {
      return {
        status: "invalid",
        reason: "此设备的生物识别凭据已失效或被移除，请使用主密码解锁。",
      };
    }
    return {
      status: "error",
      reason: "生物识别验证失败，请重试或输入主密码解锁。",
    };
  }

  if (assertion?.type !== "public-key") {
    return {
      status: "error",
      reason: "未收到有效的生物识别验证结果，请改用主密码解锁。",
    };
  }
  const pkAssertion = assertion as PublicKeyCredential;
  const valid = await verifyAssertionResponse({
    assertion: pkAssertion,
    expectedChallenge: challenge,
    expectedOrigin: env.origin,
    expectedRpId: rpId ?? env.hostname,
  });
  if (!valid) {
    return {
      status: "invalid",
      reason: "生物识别安全校验未通过，请使用主密码解锁。",
    };
  }

  if (record.envelope.mode === "webauthn-prf") {
    const prfSecret = extractPrfFirst(pkAssertion);
    if (!prfSecret) {
      return {
        status: "invalid",
        reason: "未能从设备获取解密密钥，请使用主密码解锁后重新启用。",
      };
    }
    return {
      status: "ok",
      envelope: record.envelope,
      wrappingSecret: prfSecret,
    };
  }

  if (!record.uvKey || !record.uvKeyNonce || !record.uvWrappedSecret) {
    return {
      status: "invalid",
      reason: "本地生物识别凭据不完整，请使用主密码解锁后重新启用。",
    };
  }
  try {
    const wrappingSecret = await decryptAesGcm(
      record.uvKey,
      decodeBase64Url(record.uvWrappedSecret),
      decodeBase64Url(record.uvKeyNonce),
      uvKeyAad(record.accountEmail, record.envelope.credentialId),
    );
    if (wrappingSecret.length !== 32) {
      return {
        status: "invalid",
        reason: "本地生物识别凭据损坏，请使用主密码解锁。",
      };
    }
    return {
      status: "ok",
      envelope: record.envelope,
      wrappingSecret,
    };
  } catch {
    return {
      status: "invalid",
      reason: "无法解封本地生物识别凭据，请使用主密码解锁。",
    };
  }
}

export async function clearWebBiometricForAccount(
  accountEmail: string,
  storage: BiometricStorage = defaultBiometricStorage,
): Promise<void> {
  if (!accountEmail) return;
  await storage.delete(normalizeAccountEmail(accountEmail));
}

export function biometricModeDescription(mode: BiometricMode | null): string {
  if (mode === "webauthn-prf") return "WebAuthn PRF 硬件密钥派生";
  if (mode === "webauthn-uv-key") return "本机生物识别验证（浏览器兼容模式）";
  return "";
}

export function withBiometricLabel(
  prefix: string,
  label: string,
  suffix = "",
): string {
  const lead = prefix && /^[A-Za-z0-9]/.test(label) ? `${prefix} ` : prefix;
  const trail = suffix && /[A-Za-z0-9]$/.test(label) ? ` ${suffix}` : suffix;
  return `${lead}${label}${trail}`;
}

type BiometricBridgeActions = {
  enable: () => Promise<boolean>;
  disable: () => Promise<void>;
};

export type BiometricBridgeState = {
  email: string;
  capability: WebBiometricCapability;
  checking: boolean;
  enrolled: boolean;
  mode: BiometricMode | null;
  vaultOpen: boolean;
  busy: boolean;
  actions: BiometricBridgeActions | null;
  sync: (
    patch: Partial<
      Pick<
        BiometricBridgeState,
        | "email"
        | "capability"
        | "checking"
        | "enrolled"
        | "mode"
        | "vaultOpen"
        | "busy"
        | "actions"
      >
    >,
  ) => void;
};

const defaultCapability: WebBiometricCapability = {
  available: false,
  platform: "other",
  label: "本机生物识别",
};

export const useBiometricBridgeStore = create<BiometricBridgeState>((set) => ({
  email: "",
  capability: defaultCapability,
  checking: true,
  enrolled: false,
  mode: null,
  vaultOpen: false,
  busy: false,
  actions: null,
  sync: (patch) => set(patch),
}));
