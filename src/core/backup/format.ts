import { z } from "zod";
import {
  decryptAesGcm,
  encryptAesGcm,
  randomBytes,
  TAG_BITS,
} from "../crypto/aead";
import {
  decodeBase64Url,
  decodeUtf8,
  encodeBase64Url,
  encodeUtf8,
} from "../crypto/encoding";
import { deriveWrappingKey } from "../crypto/keys";
import {
  cipherName,
  defaultKdfParameters,
  kdfParametersSchema,
} from "../crypto/protocol";
import { vaultDataSchema } from "../domain/vault";

export const MAX_BACKUP_BYTES = 24 * 1024 * 1024;
const MAX_PLAINTEXT_BYTES = 16 * 1024 * 1024;
const MAX_CIPHERTEXT_BYTES = MAX_PLAINTEXT_BYTES + TAG_BITS / 8;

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
      .min(Math.ceil(((TAG_BITS / 8) * 4) / 3))
      .max(Math.ceil((MAX_CIPHERTEXT_BYTES * 4) / 3))
      .regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict();

function backupAad(
  salt: string,
  kdf: z.infer<typeof kdfParametersSchema>,
): Uint8Array {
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

export async function exportEncryptedBackup(
  data: unknown,
  passphrase: string,
): Promise<string> {
  const parsedData = vaultDataSchema.parse(data);
  const plaintext = encodeUtf8(JSON.stringify(parsedData));
  if (plaintext.length > MAX_PLAINTEXT_BYTES)
    throw new RangeError("Backup data exceeds 16 MiB.");
  const kdf = defaultKdfParameters;
  const salt = encodeBase64Url(randomBytes(16));
  const nonce = randomBytes(12);
  const key = await deriveWrappingKey(
    passphrase,
    decodeBase64Url(salt),
    "backup",
    "file",
    kdf,
  );
  const ciphertext = await encryptAesGcm(
    key,
    plaintext,
    nonce,
    backupAad(salt, kdf),
  );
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
}

export async function importEncryptedBackup(
  text: string,
  passphrase: string,
): Promise<z.infer<typeof vaultDataSchema>> {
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
  const key = await deriveWrappingKey(
    passphrase,
    salt,
    "backup",
    "file",
    backup.kdf,
  );
  const plaintext = await decryptAesGcm(
    key,
    ciphertext,
    nonce,
    backupAad(backup.salt, backup.kdf),
  );
  if (plaintext.length > MAX_PLAINTEXT_BYTES)
    throw new RangeError("Backup data exceeds 16 MiB.");
  let data: unknown;
  try {
    data = JSON.parse(decodeUtf8(plaintext));
  } catch {
    throw new TypeError("Backup payload is not valid UTF-8 JSON.");
  }
  return vaultDataSchema.parse(data);
}
