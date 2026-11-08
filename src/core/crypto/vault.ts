import { decryptAesGcm, encryptAesGcm, randomBytes } from "./aead";
import { asArrayBuffer, decodeBase64Url, encodeBase64Url } from "./encoding";
import { deriveWrappingKey } from "./keys";
import {
  cipherName,
  defaultKdfParameters,
  type EncryptedObject,
  encryptedObjectSchema,
  type GenerationId,
  type KdfParameters,
  type KeyEnvelope,
  keyEnvelopeAad,
  keyEnvelopeSchema,
  type ObjectId,
  objectAad,
  type VaultId,
} from "./protocol";

export async function wrapVaultKey(input: {
  passphrase: string;
  vaultKey: Uint8Array;
  vaultId: VaultId;
  keyRevision: number;
  purpose: "master" | "recovery";
  kdf?: KdfParameters;
}): Promise<KeyEnvelope> {
  if (input.vaultKey.length !== 32)
    throw new TypeError("Vault key must be 32 bytes.");
  const kdf = input.kdf ?? defaultKdfParameters;
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const metadata = {
    purpose: input.purpose,
    vaultId: input.vaultId,
    keyRevision: input.keyRevision,
    kdf,
    salt: encodeBase64Url(salt),
  } as const;
  const key = await deriveWrappingKey(
    input.passphrase,
    salt,
    input.purpose,
    `${input.vaultId}:${input.keyRevision}`,
    kdf,
  );
  const ciphertext = await encryptAesGcm(
    key,
    input.vaultKey,
    nonce,
    keyEnvelopeAad(metadata),
  );
  return keyEnvelopeSchema.parse({
    version: 1,
    cipher: cipherName,
    ...metadata,
    nonce: encodeBase64Url(nonce),
    ciphertext: encodeBase64Url(ciphertext),
  });
}

export async function unwrapVaultKey(
  passphrase: string,
  input: unknown,
): Promise<Uint8Array> {
  const envelope = keyEnvelopeSchema.parse(input);
  const key = await deriveWrappingKey(
    passphrase,
    decodeBase64Url(envelope.salt),
    envelope.purpose,
    `${envelope.vaultId}:${envelope.keyRevision}`,
    envelope.kdf,
  );
  const keyBytes = await decryptAesGcm(
    key,
    decodeBase64Url(envelope.ciphertext),
    decodeBase64Url(envelope.nonce),
    keyEnvelopeAad(envelope),
  );
  if (keyBytes.length !== 32)
    throw new TypeError("Unwrapped vault key is invalid.");
  return keyBytes;
}

export async function encryptObject(input: {
  vaultKey: Uint8Array;
  vaultId: VaultId;
  generationId: GenerationId;
  objectId: ObjectId;
  kind: "record" | "folder";
  revision: number;
  plaintext: Uint8Array;
}): Promise<EncryptedObject> {
  const nonce = randomBytes(12);
  const metadata = {
    vaultId: input.vaultId,
    generationId: input.generationId,
    objectId: input.objectId,
    kind: input.kind,
    revision: input.revision,
  } as const;
  const ciphertext = await encryptAesGcm(
    await importVaultKey(input.vaultKey),
    input.plaintext,
    nonce,
    objectAad(metadata),
  );
  return encryptedObjectSchema.parse({
    version: 1,
    cipher: cipherName,
    ...metadata,
    nonce: encodeBase64Url(nonce),
    ciphertext: encodeBase64Url(ciphertext),
  });
}

export async function decryptObject(
  vaultKey: Uint8Array,
  input: unknown,
): Promise<Uint8Array> {
  const object = encryptedObjectSchema.parse(input);
  return decryptAesGcm(
    await importVaultKey(vaultKey),
    decodeBase64Url(object.ciphertext),
    decodeBase64Url(object.nonce),
    objectAad(object),
  );
}

async function importVaultKey(bytes: Uint8Array): Promise<CryptoKey> {
  if (bytes.length !== 32) throw new TypeError("Vault key must be 32 bytes.");
  return crypto.subtle.importKey(
    "raw",
    asArrayBuffer(bytes),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
