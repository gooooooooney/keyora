import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes as nodeRandomBytes,
} from "node:crypto";
import { argon2id } from "hash-wasm";
import { expect, it } from "vitest";
import { decodeUtf8 } from "../../src/core/crypto/encoding";
import {
  type CryptoProvider,
  createCryptoEngine,
} from "../../src/core/crypto/engine";
import { expectedProtocolResults, protocolFixture } from "./protocol-results";

const nodeCryptoProvider: CryptoProvider = {
  randomBytes(length) {
    return new Uint8Array(nodeRandomBytes(length));
  },
  async argon2id({
    password,
    salt,
    iterations,
    parallelism,
    memoryKiB,
    hashLength,
  }) {
    return argon2id({
      password,
      salt,
      iterations,
      parallelism,
      memorySize: memoryKiB,
      hashLength,
      outputType: "binary",
    });
  },
  async hkdfSha256({ ikm, salt, info, length }) {
    return new Uint8Array(hkdfSync("sha256", ikm, salt, info, length));
  },
  async aesGcmEncrypt({ key, plaintext, nonce, associatedData }) {
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(associatedData);
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return new Uint8Array(Buffer.concat([encrypted, tag]));
  },
  async aesGcmDecrypt({ key, ciphertext, nonce, associatedData }) {
    if (ciphertext.length < 16)
      throw new Error("Ciphertext shorter than GCM tag.");
    const data = ciphertext.subarray(0, ciphertext.length - 16);
    const tag = ciphertext.subarray(ciphertext.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAAD(associatedData);
    decipher.setAuthTag(tag);
    return new Uint8Array(
      Buffer.concat([decipher.update(data), decipher.final()]),
    );
  },
  async sha256(data) {
    return new Uint8Array(createHash("sha256").update(data).digest());
  },
};

it("matches Keyora v1 crypto protocol vectors byte-for-byte with an injected non-WebCrypto provider", async () => {
  const engine = createCryptoEngine(nodeCryptoProvider);
  const vaultKey = Uint8Array.from(
    protocolFixture.vaultKeyHex.match(/../g) ?? [],
    (part) => Number.parseInt(part, 16),
  );
  const hex = (bytes: Uint8Array) =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

  expect(
    hex(
      await engine.unwrapVaultKey(
        protocolFixture.passphrase,
        protocolFixture.masterEnvelope,
      ),
    ),
  ).toBe(expectedProtocolResults.masterKeyHex);

  expect(
    hex(
      await engine.unwrapVaultKey(
        protocolFixture.passphrase,
        protocolFixture.recoveryEnvelope,
      ),
    ),
  ).toBe(expectedProtocolResults.recoveryKeyHex);

  expect(
    decodeUtf8(await engine.decryptObject(vaultKey, protocolFixture.object)),
  ).toBe(expectedProtocolResults.objectPlaintext);

  expect(
    await engine.importEncryptedBackup(
      JSON.stringify(protocolFixture.backup),
      protocolFixture.passphrase,
    ),
  ).toEqual(expectedProtocolResults.backupPlaintext);

  // Round-trip encrypt & decrypt with the injected engine
  const wrapped = await engine.wrapVaultKey({
    passphrase: protocolFixture.passphrase,
    vaultKey,
    vaultId: protocolFixture.masterEnvelope.vaultId,
    keyRevision: 2,
    purpose: "master",
  });
  expect(
    hex(await engine.unwrapVaultKey(protocolFixture.passphrase, wrapped)),
  ).toBe(protocolFixture.vaultKeyHex);
}, 30_000);
