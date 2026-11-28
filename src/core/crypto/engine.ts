import { z } from "zod";
import { type VaultData, vaultDataSchema } from "../domain/vault";
import {
  decodeBase64Url,
  decodeUtf8,
  encodeBase64Url,
  encodeUtf8,
} from "./encoding";
import {
  cipherName,
  defaultKdfParameters,
  type EncryptedObject,
  encryptedObjectSchema,
  type GenerationId,
  type KdfParameters,
  type KeyEnvelope,
  kdfParametersSchema,
  keyEnvelopeAad,
  keyEnvelopeSchema,
  type ObjectId,
  objectAad,
  type VaultId,
} from "./protocol";

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_BACKUP_BYTES = 24 * 1024 * 1024;
const MAX_PLAINTEXT_BYTES = 16 * 1024 * 1024;
const MAX_CIPHERTEXT_BYTES = MAX_PLAINTEXT_BYTES + TAG_BYTES;

const backupSchema = z
  .object({
    format: z.literal("keyora-backup"),
    version: z.literal(1),
    cipher: z.literal(cipherName),
    kdf: kdfParametersSchema,
    salt: z
      .string()
      .length(22)
      .regex(/^[A-Za-z0-9_-]+$/),
    nonce: z
      .string()
      .length(16)
      .regex(/^[A-Za-z0-9_-]+$/),
    ciphertext: z
      .string()
      .min(Math.ceil((TAG_BYTES * 4) / 3))
      .max(Math.ceil((MAX_CIPHERTEXT_BYTES * 4) / 3))
      .regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict();

function backupAad(salt: string, kdf: KdfParameters): Uint8Array {
  return encodeUtf8(
    JSON.stringify([
      "keyora-backup",
      1,
      cipherName,
      kdf.algorithm,
      kdf.version,
      kdf.memoryKiB,
      kdf.iterations,
      kdf.parallelism,
      kdf.outputBytes,
      salt,
    ]),
  );
}

export interface CryptoProvider {
  randomBytes(length: number): Uint8Array;
  argon2id(input: {
    password: Uint8Array;
    salt: Uint8Array;
    iterations: number;
    parallelism: number;
    memoryKiB: number;
    hashLength: number;
  }): Promise<Uint8Array>;
  hkdfSha256(input: {
    ikm: Uint8Array;
    salt: Uint8Array;
    info: Uint8Array;
    length: number;
  }): Promise<Uint8Array>;
  aesGcmEncrypt(input: {
    key: Uint8Array;
    plaintext: Uint8Array;
    nonce: Uint8Array;
    associatedData: Uint8Array;
  }): Promise<Uint8Array>;
  aesGcmDecrypt(input: {
    key: Uint8Array;
    ciphertext: Uint8Array;
    nonce: Uint8Array;
    associatedData: Uint8Array;
  }): Promise<Uint8Array>;
  sha256(data: Uint8Array): Promise<Uint8Array>;
}

export type CryptoEngine = ReturnType<typeof createCryptoEngine>;

export function createCryptoEngine(provider: CryptoProvider) {
  function randomBytes(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length <= 0 || length > 1024 * 1024)
      throw new RangeError("Random byte length is out of bounds.");
    return provider.randomBytes(length);
  }

  async function deriveWrappingKeyBytes(
    passphrase: string,
    salt: Uint8Array,
    purpose: "master" | "recovery" | "backup",
    scope: string,
    parameters: KdfParameters = defaultKdfParameters,
  ): Promise<Uint8Array> {
    const kdf = kdfParametersSchema.parse(parameters);
    if (salt.length !== 16) throw new TypeError("KDF salt must be 16 bytes.");
    const password = encodeUtf8(passphrase);
    if (password.length === 0 || password.length > 4096)
      throw new TypeError("Passphrase must contain 1 to 4096 UTF-8 bytes.");

    const argonKey = await provider.argon2id({
      password,
      salt,
      iterations: kdf.iterations,
      parallelism: kdf.parallelism,
      memoryKiB: kdf.memoryKiB,
      hashLength: kdf.outputBytes,
    });
    const info = encodeUtf8(`keyora:v1:${purpose}:${scope}`);
    try {
      const derived = await provider.hkdfSha256({
        ikm: argonKey,
        salt,
        info,
        length: 32,
      });
      if (derived.length !== 32)
        throw new TypeError("Derived wrapping key must be 32 bytes.");
      return derived;
    } finally {
      argonKey.fill(0);
    }
  }

  async function wrapVaultKey(input: {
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
    const nonce = randomBytes(NONCE_BYTES);
    const metadata = {
      purpose: input.purpose,
      vaultId: input.vaultId,
      keyRevision: input.keyRevision,
      kdf,
      salt: encodeBase64Url(salt),
    } as const;
    const key = await deriveWrappingKeyBytes(
      input.passphrase,
      salt,
      input.purpose,
      `${input.vaultId}:${input.keyRevision}`,
      kdf,
    );
    try {
      const ciphertext = await provider.aesGcmEncrypt({
        key,
        plaintext: input.vaultKey,
        nonce,
        associatedData: keyEnvelopeAad(metadata),
      });
      return keyEnvelopeSchema.parse({
        version: 1,
        cipher: cipherName,
        ...metadata,
        nonce: encodeBase64Url(nonce),
        ciphertext: encodeBase64Url(ciphertext),
      });
    } finally {
      key.fill(0);
    }
  }

  async function unwrapVaultKey(
    passphrase: string,
    input: unknown,
  ): Promise<Uint8Array> {
    const envelope = keyEnvelopeSchema.parse(input);
    const key = await deriveWrappingKeyBytes(
      passphrase,
      decodeBase64Url(envelope.salt),
      envelope.purpose,
      `${envelope.vaultId}:${envelope.keyRevision}`,
      envelope.kdf,
    );
    try {
      const keyBytes = await provider.aesGcmDecrypt({
        key,
        ciphertext: decodeBase64Url(envelope.ciphertext),
        nonce: decodeBase64Url(envelope.nonce),
        associatedData: keyEnvelopeAad(envelope),
      });
      if (keyBytes.length !== 32)
        throw new TypeError("Unwrapped vault key is invalid.");
      return keyBytes;
    } finally {
      key.fill(0);
    }
  }

  async function encryptObject(input: {
    vaultKey: Uint8Array;
    vaultId: VaultId;
    generationId: GenerationId;
    objectId: ObjectId;
    kind: "record" | "folder";
    revision: number;
    plaintext: Uint8Array;
  }): Promise<EncryptedObject> {
    if (input.vaultKey.length !== 32)
      throw new TypeError("Vault key must be 32 bytes.");
    const nonce = randomBytes(NONCE_BYTES);
    const metadata = {
      vaultId: input.vaultId,
      generationId: input.generationId,
      objectId: input.objectId,
      kind: input.kind,
      revision: input.revision,
    } as const;
    const ciphertext = await provider.aesGcmEncrypt({
      key: input.vaultKey,
      plaintext: input.plaintext,
      nonce,
      associatedData: objectAad(metadata),
    });
    return encryptedObjectSchema.parse({
      version: 1,
      cipher: cipherName,
      ...metadata,
      nonce: encodeBase64Url(nonce),
      ciphertext: encodeBase64Url(ciphertext),
    });
  }

  async function decryptObject(
    vaultKey: Uint8Array,
    input: unknown,
  ): Promise<Uint8Array> {
    if (vaultKey.length !== 32)
      throw new TypeError("Vault key must be 32 bytes.");
    const object = encryptedObjectSchema.parse(input);
    return provider.aesGcmDecrypt({
      key: vaultKey,
      ciphertext: decodeBase64Url(object.ciphertext),
      nonce: decodeBase64Url(object.nonce),
      associatedData: objectAad(object),
    });
  }

  async function exportEncryptedBackup(
    data: unknown,
    passphrase: string,
  ): Promise<string> {
    const parsedData = vaultDataSchema.parse(data);
    const plaintext = encodeUtf8(JSON.stringify(parsedData));
    if (plaintext.length > MAX_PLAINTEXT_BYTES)
      throw new RangeError("Backup data exceeds 16 MiB.");
    const kdf = defaultKdfParameters;
    const salt = encodeBase64Url(randomBytes(16));
    const nonce = randomBytes(NONCE_BYTES);
    const key = await deriveWrappingKeyBytes(
      passphrase,
      decodeBase64Url(salt),
      "backup",
      "file",
      kdf,
    );
    try {
      const ciphertext = await provider.aesGcmEncrypt({
        key,
        plaintext,
        nonce,
        associatedData: backupAad(salt, kdf),
      });
      const output = JSON.stringify({
        format: "keyora-backup",
        version: 1,
        cipher: cipherName,
        kdf,
        salt,
        nonce: encodeBase64Url(nonce),
        ciphertext: encodeBase64Url(ciphertext),
      });
      if (encodeUtf8(output).length > MAX_BACKUP_BYTES)
        throw new RangeError("Encrypted backup exceeds 24 MiB.");
      return output;
    } finally {
      key.fill(0);
    }
  }

  async function importEncryptedBackup(
    text: string,
    passphrase: string,
  ): Promise<VaultData> {
    if (encodeUtf8(text).length > MAX_BACKUP_BYTES)
      throw new RangeError("Encrypted backup exceeds 24 MiB.");
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new TypeError("Backup is not valid JSON.");
    }
    const backup = backupSchema.parse(raw);
    const ciphertext = decodeBase64Url(backup.ciphertext);
    const salt = decodeBase64Url(backup.salt);
    const nonce = decodeBase64Url(backup.nonce);
    const key = await deriveWrappingKeyBytes(
      passphrase,
      salt,
      "backup",
      "file",
      backup.kdf,
    );
    try {
      const plaintext = await provider.aesGcmDecrypt({
        key,
        ciphertext,
        nonce,
        associatedData: backupAad(backup.salt, backup.kdf),
      });
      if (plaintext.length > MAX_PLAINTEXT_BYTES)
        throw new RangeError("Backup data exceeds 16 MiB.");
      let data: unknown;
      try {
        data = JSON.parse(decodeUtf8(plaintext));
      } catch {
        throw new TypeError("Backup payload is not valid UTF-8 JSON.");
      }
      return vaultDataSchema.parse(data);
    } finally {
      key.fill(0);
    }
  }

  async function sha256Hex(data: Uint8Array): Promise<string> {
    const digest = await provider.sha256(data);
    return Array.from(digest, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }

  return {
    randomBytes,
    deriveWrappingKeyBytes,
    wrapVaultKey,
    unwrapVaultKey,
    encryptObject,
    decryptObject,
    exportEncryptedBackup,
    importEncryptedBackup,
    sha256Hex,
  };
}
