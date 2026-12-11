import { z } from "zod";
import { decryptAesGcm, encryptAesGcm, randomBytes } from "./aead";
import {
  asArrayBuffer,
  decodeBase64Url,
  encodeBase64Url,
  encodeUtf8,
} from "./encoding";
import {
  cipherName,
  cryptoVersion,
  type GenerationId,
  generationIdSchema,
  type VaultId,
  vaultIdSchema,
} from "./protocol";

const base64UrlPattern = /^[A-Za-z0-9_-]+$/;

export const biometricModeSchema = z.enum(["webauthn-prf", "webauthn-uv-key"]);
export type BiometricMode = z.infer<typeof biometricModeSchema>;

export const biometricWrappingSecretSchema = z
  .string()
  .length(43)
  .regex(base64UrlPattern);

export const biometricCredentialIdSchema = z
  .string()
  .min(1)
  .max(1024)
  .regex(base64UrlPattern);

export const biometricEnvelopeSchema = z
  .object({
    version: z.literal(cryptoVersion),
    cipher: z.literal(cipherName),
    mode: biometricModeSchema,
    accountEmail: z.string().min(1).max(320),
    credentialId: biometricCredentialIdSchema,
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    keyRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    salt: z.string().length(22).regex(base64UrlPattern),
    nonce: z.string().length(16).regex(base64UrlPattern),
    ciphertext: z.string().min(1).max(256).regex(base64UrlPattern),
  })
  .strict();

export type BiometricEnvelope = z.infer<typeof biometricEnvelopeSchema>;

export function biometricEnvelopeAad(
  envelope: Pick<
    BiometricEnvelope,
    | "mode"
    | "accountEmail"
    | "credentialId"
    | "vaultId"
    | "generationId"
    | "keyRevision"
    | "salt"
  >,
): Uint8Array {
  return encodeUtf8(
    JSON.stringify([
      "keyora-biometric-envelope",
      cryptoVersion,
      envelope.mode,
      envelope.accountEmail,
      envelope.credentialId,
      envelope.vaultId,
      envelope.generationId,
      envelope.keyRevision,
      envelope.salt,
    ]),
  );
}

async function deriveBiometricWrappingKey(
  secret: Uint8Array,
  salt: Uint8Array,
  scope: string,
): Promise<CryptoKey> {
  if (secret.length !== 32)
    throw new TypeError("Biometric wrapping secret must be 32 bytes.");
  if (salt.length !== 16)
    throw new TypeError("Biometric KDF salt must be 16 bytes.");
  const material = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(secret),
    "HKDF",
    false,
    ["deriveKey"],
  );
  const info = encodeUtf8(`keyora:v1:biometric:${scope}`);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: asArrayBuffer(salt),
      info: asArrayBuffer(info),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function wrapVaultKeyForBiometric(input: {
  secret: Uint8Array;
  vaultKey: Uint8Array;
  mode: BiometricMode;
  accountEmail: string;
  credentialId: string;
  vaultId: VaultId;
  generationId: GenerationId;
  keyRevision: number;
}): Promise<BiometricEnvelope> {
  if (input.vaultKey.length !== 32)
    throw new TypeError("Vault key must be 32 bytes.");
  const accountEmail = input.accountEmail.trim().toLowerCase();
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const metadata = {
    mode: input.mode,
    accountEmail,
    credentialId: input.credentialId,
    vaultId: input.vaultId,
    generationId: input.generationId,
    keyRevision: input.keyRevision,
    salt: encodeBase64Url(salt),
  } as const;
  const wrappingKey = await deriveBiometricWrappingKey(
    input.secret,
    salt,
    `${accountEmail}:${input.vaultId}:${input.keyRevision}`,
  );
  const ciphertext = await encryptAesGcm(
    wrappingKey,
    input.vaultKey,
    nonce,
    biometricEnvelopeAad(metadata),
  );
  return biometricEnvelopeSchema.parse({
    version: cryptoVersion,
    cipher: cipherName,
    ...metadata,
    nonce: encodeBase64Url(nonce),
    ciphertext: encodeBase64Url(ciphertext),
  });
}

export async function unwrapVaultKeyFromBiometric(
  secret: Uint8Array,
  input: unknown,
): Promise<Uint8Array> {
  const envelope = biometricEnvelopeSchema.parse(input);
  const wrappingKey = await deriveBiometricWrappingKey(
    secret,
    decodeBase64Url(envelope.salt),
    `${envelope.accountEmail}:${envelope.vaultId}:${envelope.keyRevision}`,
  );
  const keyBytes = await decryptAesGcm(
    wrappingKey,
    decodeBase64Url(envelope.ciphertext),
    decodeBase64Url(envelope.nonce),
    biometricEnvelopeAad(envelope),
  );
  if (keyBytes.length !== 32)
    throw new TypeError("Unwrapped vault key is invalid.");
  return keyBytes;
}
