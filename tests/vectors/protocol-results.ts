import { z } from "zod";
import { importEncryptedBackup } from "../../src/core/backup/format";
import {
  decodeBase64Url,
  decodeUtf8,
  encodeBase64Url,
} from "../../src/core/crypto/encoding";
import {
  encryptedObjectSchema,
  keyEnvelopeSchema,
} from "../../src/core/crypto/protocol";
import { decryptObject, unwrapVaultKey } from "../../src/core/crypto/vault";
import { vaultDataSchema } from "../../src/core/domain/vault";
import data from "./protocol-v1.json" with { type: "json" };

export const protocolFixture = z
  .object({
    passphrase: z.string(),
    vaultKeyHex: z.string().regex(/^[0-9a-f]{64}$/),
    masterEnvelope: keyEnvelopeSchema,
    recoveryEnvelope: keyEnvelopeSchema,
    object: encryptedObjectSchema,
    objectPlaintext: z.string(),
    backup: z.record(z.string(), z.unknown()),
    backupPlaintext: vaultDataSchema,
  })
  .parse(data);

export async function protocolResults() {
  const vaultKey = Uint8Array.from(
    protocolFixture.vaultKeyHex.match(/../g) ?? [],
    (part) => Number.parseInt(part, 16),
  );
  const hex = (bytes: Uint8Array) =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return {
    masterKeyHex: hex(
      await unwrapVaultKey(
        protocolFixture.passphrase,
        protocolFixture.masterEnvelope,
      ),
    ),
    recoveryKeyHex: hex(
      await unwrapVaultKey(
        protocolFixture.passphrase,
        protocolFixture.recoveryEnvelope,
      ),
    ),
    objectPlaintext: decodeUtf8(
      await decryptObject(vaultKey, protocolFixture.object),
    ),
    backupPlaintext: await importEncryptedBackup(
      JSON.stringify(protocolFixture.backup),
      protocolFixture.passphrase,
    ),
  };
}

export const expectedProtocolResults = {
  masterKeyHex: protocolFixture.vaultKeyHex,
  recoveryKeyHex: protocolFixture.vaultKeyHex,
  objectPlaintext: protocolFixture.objectPlaintext,
  backupPlaintext: protocolFixture.backupPlaintext,
};

export async function protocolRejections() {
  const vaultKey = Uint8Array.from(
    protocolFixture.vaultKeyHex.match(/../g) ?? [],
    (part) => Number.parseInt(part, 16),
  );
  const changed = decodeBase64Url(protocolFixture.object.ciphertext);
  changed[0] = (changed[0] ?? 0) ^ 1;
  const operations = [
    () =>
      unwrapVaultKey(
        "fixture@example.invalid",
        protocolFixture.recoveryEnvelope,
      ),
    () =>
      unwrapVaultKey(protocolFixture.passphrase, {
        ...protocolFixture.masterEnvelope,
        keyRevision: 8,
      }),
    () => decryptObject(vaultKey, { ...protocolFixture.object, revision: 4 }),
    () =>
      decryptObject(vaultKey, {
        ...protocolFixture.object,
        ciphertext: encodeBase64Url(changed),
      }),
    () =>
      importEncryptedBackup(
        JSON.stringify({
          ...protocolFixture.backup,
          nonce: "AAAAAAAAAAAAAAAA",
        }),
        protocolFixture.passphrase,
      ),
  ];
  const rejected: boolean[] = [];
  for (const operation of operations) {
    try {
      await operation();
      rejected.push(false);
    } catch {
      rejected.push(true);
    }
  }
  return rejected;
}
