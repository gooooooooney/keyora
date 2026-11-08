import { expect, it } from "vitest";
import {
  importEncryptedBackup,
  MAX_BACKUP_BYTES,
} from "../../../src/core/backup/format";
import { encryptAesGcm } from "../../../src/core/crypto/aead";
import { encodeBase64Url, encodeUtf8 } from "../../../src/core/crypto/encoding";
import { deriveWrappingKey } from "../../../src/core/crypto/keys";
import {
  cipherName,
  defaultKdfParameters,
} from "../../../src/core/crypto/protocol";
import { vaultDataSchema } from "../../../src/core/domain/vault";

it("rejects valid authenticated backups whose plaintext exceeds 16 MiB", async () => {
  const data = vaultDataSchema.parse({
    folders: [],
    records: Array.from({ length: 1700 }, (_, index) => ({
      id: `fictional-${index}`,
      name: "fictional",
      username: "",
      password: "fictional",
      website: "",
      notes: "x".repeat(10000),
      folderId: null,
      favorite: false,
      revision: 1,
      deletedAt: null,
    })),
  });
  const plaintext = encodeUtf8(JSON.stringify(data));
  expect(plaintext.byteLength).toBeGreaterThan(16 * 1024 * 1024);
  const saltBytes = new Uint8Array(16).fill(1);
  const salt = encodeBase64Url(saltBytes);
  const nonce = new Uint8Array(12).fill(2);
  const kdf = defaultKdfParameters;
  const key = await deriveWrappingKey(
    "fictional-passphrase",
    saltBytes,
    "backup",
    "file",
    kdf,
  );
  const aad = encodeUtf8(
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
  const ciphertext = await encryptAesGcm(key, plaintext, nonce, aad);
  const file = JSON.stringify({
    format: "keyora-backup",
    version: 1,
    cipher: cipherName,
    kdf,
    salt,
    nonce: encodeBase64Url(nonce),
    ciphertext: encodeBase64Url(ciphertext),
  });
  expect(encodeUtf8(file).byteLength).toBeLessThan(MAX_BACKUP_BYTES);
  const outcome = await importEncryptedBackup(
    file,
    "fictional-passphrase",
  ).then(
    (value) => ({ accepted: true, recordCount: value.records.length }),
    () => ({ accepted: false, recordCount: 0 }),
  );
  expect(outcome).toEqual({ accepted: false, recordCount: 0 });
}, 60_000);
