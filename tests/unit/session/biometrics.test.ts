import { expect, it } from "vitest";
import { randomBytes } from "../../../src/core/crypto/aead";
import { wrapVaultKeyForBiometric } from "../../../src/core/crypto/biometric";
import {
  asArrayBuffer,
  encodeBase64Url,
  encodeUtf8,
} from "../../../src/core/crypto/encoding";
import {
  generationIdSchema,
  vaultIdSchema,
} from "../../../src/core/crypto/protocol";
import {
  createWebBiometricCredential,
  detectWebBiometricCapability,
  type StoredWebBiometricRecord,
  verifyWebBiometricCredential,
  type WebBiometricEnv,
} from "../../../src/web/session/biometrics";

const vaultId = vaultIdSchema.parse("11111111-1111-4111-8111-111111111111");
const generationId = generationIdSchema.parse(
  "22222222-2222-4222-8222-222222222222",
);

async function makeAuthenticatorData(
  rpId: string,
  flags: number,
): Promise<ArrayBuffer> {
  const rpIdHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", asArrayBuffer(encodeUtf8(rpId))),
  );
  const data = new Uint8Array(37);
  data.set(rpIdHash, 0);
  data[32] = flags;
  return asArrayBuffer(data);
}

function makeClientData(input: {
  challenge: BufferSource;
  origin: string;
  type?: string;
}): ArrayBuffer {
  const bytes =
    input.challenge instanceof ArrayBuffer
      ? new Uint8Array(input.challenge)
      : new Uint8Array(
          input.challenge.buffer,
          input.challenge.byteOffset,
          input.challenge.byteLength,
        );
  return asArrayBuffer(
    encodeUtf8(
      JSON.stringify({
        type: input.type ?? "webauthn.get",
        challenge: encodeBase64Url(bytes),
        origin: input.origin,
      }),
    ),
  );
}

function mockMacEnv(overrides: Partial<WebBiometricEnv> = {}): WebBiometricEnv {
  return {
    isSecureContext: true,
    hostname: "keyora.gooney.app",
    origin: "https://keyora.gooney.app",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    platform: "MacIntel",
    maxTouchPoints: 0,
    isUserVerifyingPlatformAuthenticatorAvailable: async () => true,
    ...overrides,
  };
}

it("detects Touch ID capability on macOS and reports unavailability when insecure or unsupported", async () => {
  const mac = await detectWebBiometricCapability(
    mockMacEnv({
      credentials: {
        create: async () => null,
        get: async () => null,
      },
    }),
  );
  expect(mac).toEqual({
    available: true,
    platform: "macos",
    label: "触控 ID",
  });

  const insecure = await detectWebBiometricCapability(
    mockMacEnv({ isSecureContext: false }),
  );
  expect(insecure.available).toBe(false);
  expect(insecure.reason).toContain("HTTPS");

  const noHardware = await detectWebBiometricCapability(
    mockMacEnv({
      credentials: {
        create: async () => null,
        get: async () => null,
      },
      isUserVerifyingPlatformAuthenticatorAvailable: async () => false,
    }),
  );
  expect(noHardware.available).toBe(false);
  expect(noHardware.label).toBe("触控 ID");
});

it("enrolls and verifies using 1-tap WebAuthn PRF when create returns prf.results.first", async () => {
  const rawId = randomBytes(32);
  const prfOutput = randomBytes(32);
  const env = mockMacEnv({
    credentials: {
      create: async () =>
        ({
          type: "public-key",
          rawId: asArrayBuffer(rawId),
          response: { getTransports: () => ["internal"] },
          getClientExtensionResults: () => ({
            prf: {
              enabled: true,
              results: { first: asArrayBuffer(prfOutput) },
            },
          }),
        }) as unknown as PublicKeyCredential,
      get: async (options) => {
        const publicKey = options?.publicKey;
        if (!publicKey) return null;
        return {
          type: "public-key",
          rawId: asArrayBuffer(rawId),
          response: {
            clientDataJSON: makeClientData({
              challenge: publicKey.challenge,
              origin: "https://keyora.gooney.app",
            }),
            authenticatorData: await makeAuthenticatorData(
              "keyora.gooney.app",
              0x05, // UP | UV
            ),
          },
          getClientExtensionResults: () => ({
            prf: { results: { first: asArrayBuffer(prfOutput) } },
          }),
        } as unknown as PublicKeyCredential;
      },
    },
  });

  const draft = await createWebBiometricCredential("mac@example.com", env);
  expect(draft.status).toBe("ok");
  if (draft.status !== "ok") return;
  expect(draft.mode).toBe("webauthn-prf");
  expect(draft.wrappingSecret).toEqual(prfOutput);
  expect(draft.prfSalt).toBeTruthy();

  const envelope = await wrapVaultKeyForBiometric({
    secret: draft.wrappingSecret,
    vaultKey: randomBytes(32),
    mode: draft.mode,
    accountEmail: "mac@example.com",
    credentialId: draft.credentialId,
    vaultId,
    generationId,
    keyRevision: 1,
  });

  const record: StoredWebBiometricRecord = {
    accountEmail: "mac@example.com",
    envelope,
    transports: draft.transports,
    prfSalt: draft.prfSalt,
    createdAt: Date.now(),
  };

  const verified = await verifyWebBiometricCredential(record, env);
  expect(verified.status).toBe("ok");
  if (verified.status !== "ok") return;
  expect(verified.wrappingSecret).toEqual(prfOutput);
});

it("falls back to non-extractable UV key when platform authenticator lacks PRF and rejects missing UV flag", async () => {
  const rawId = randomBytes(32);
  let createCalls = 0;
  let flagsToReturn = 0x05; // UP | UV
  const env = mockMacEnv({
    credentials: {
      create: async (options) => {
        createCalls++;
        if (options?.publicKey?.extensions) {
          throw new DOMException("PRF unsupported", "NotSupportedError");
        }
        return {
          type: "public-key",
          rawId: asArrayBuffer(rawId),
          response: { getTransports: () => ["internal"] },
          getClientExtensionResults: () => ({}),
        } as unknown as PublicKeyCredential;
      },
      get: async (options) => {
        const publicKey = options?.publicKey;
        if (!publicKey) return null;
        return {
          type: "public-key",
          rawId: asArrayBuffer(rawId),
          response: {
            clientDataJSON: makeClientData({
              challenge: publicKey.challenge,
              origin: "https://keyora.gooney.app",
            }),
            authenticatorData: await makeAuthenticatorData(
              "keyora.gooney.app",
              flagsToReturn,
            ),
          },
          getClientExtensionResults: () => ({}),
        } as unknown as PublicKeyCredential;
      },
    },
  });

  const draft = await createWebBiometricCredential("mac@example.com", env);
  expect(createCalls).toBe(2);
  expect(draft.status).toBe("ok");
  if (draft.status !== "ok") return;
  expect(draft.mode).toBe("webauthn-uv-key");
  expect(draft.uvKey?.extractable).toBe(false);

  const expectedSecret = new Uint8Array(draft.wrappingSecret);
  const envelope = await wrapVaultKeyForBiometric({
    secret: draft.wrappingSecret,
    vaultKey: randomBytes(32),
    mode: draft.mode,
    accountEmail: "mac@example.com",
    credentialId: draft.credentialId,
    vaultId,
    generationId,
    keyRevision: 1,
  });

  const record: StoredWebBiometricRecord = {
    accountEmail: "mac@example.com",
    envelope,
    transports: draft.transports,
    uvKey: draft.uvKey,
    uvKeyNonce: draft.uvKeyNonce,
    uvWrappedSecret: draft.uvWrappedSecret,
    createdAt: Date.now(),
  };

  const verified = await verifyWebBiometricCredential(record, env);
  expect(verified.status).toBe("ok");
  if (verified.status === "ok") {
    expect(verified.wrappingSecret).toEqual(expectedSecret);
  }

  // Must reject if UV bit (0x04) is missing (only UP bit 0x01 set)
  flagsToReturn = 0x01;
  const unverified = await verifyWebBiometricCredential(record, env);
  expect(unverified.status).toBe("invalid");
});

it("returns cancelled when the user dismisses the Touch ID prompt", async () => {
  const rawId = randomBytes(32);
  const env = mockMacEnv({
    credentials: {
      create: async () => {
        throw new DOMException("User cancelled", "NotAllowedError");
      },
      get: async () => {
        throw new DOMException("User cancelled", "NotAllowedError");
      },
    },
  });

  expect(await createWebBiometricCredential("mac@example.com", env)).toEqual({
    status: "cancelled",
  });

  const envelope = await wrapVaultKeyForBiometric({
    secret: randomBytes(32),
    vaultKey: randomBytes(32),
    mode: "webauthn-prf",
    accountEmail: "mac@example.com",
    credentialId: encodeBase64Url(rawId),
    vaultId,
    generationId,
    keyRevision: 1,
  });
  const result = await verifyWebBiometricCredential(
    {
      accountEmail: "mac@example.com",
      envelope,
      transports: ["internal"],
      prfSalt: encodeBase64Url(randomBytes(32)),
      createdAt: Date.now(),
    },
    env,
  );
  expect(result).toEqual({ status: "cancelled" });
});
