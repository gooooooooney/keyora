import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { createMobileCryptoProvider } from "../../apps/mobile/src/crypto/provider";
import { decodeUtf8, encodeUtf8 } from "../../src/core/crypto/encoding";
import { createCryptoEngine } from "../../src/core/crypto/engine";
import {
  decryptObject,
  encryptObject,
  unwrapVaultKey,
  wrapVaultKey,
} from "../../src/core/crypto/vault";
import { expectedProtocolResults, protocolFixture } from "./protocol-results";

it("decrypts official Keyora v1 vectors and round-trips with Web crypto byte-for-byte", async () => {
  const mobileEngine = createCryptoEngine(
    createMobileCryptoProvider({
      randomBytes: (length) => new Uint8Array(randomBytes(length)),
    }),
  );
  const vaultKey = Uint8Array.from(
    protocolFixture.vaultKeyHex.match(/../g) ?? [],
    (part) => Number.parseInt(part, 16),
  );
  const hex = (bytes: Uint8Array) =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

  // Mobile decrypts all official v1 vectors
  expect(
    hex(
      await mobileEngine.unwrapVaultKey(
        protocolFixture.passphrase,
        protocolFixture.masterEnvelope,
      ),
    ),
  ).toBe(expectedProtocolResults.masterKeyHex);

  expect(
    hex(
      await mobileEngine.unwrapVaultKey(
        protocolFixture.passphrase,
        protocolFixture.recoveryEnvelope,
      ),
    ),
  ).toBe(expectedProtocolResults.recoveryKeyHex);

  expect(
    decodeUtf8(
      await mobileEngine.decryptObject(vaultKey, protocolFixture.object),
    ),
  ).toBe(expectedProtocolResults.objectPlaintext);

  expect(
    await mobileEngine.importEncryptedBackup(
      JSON.stringify(protocolFixture.backup),
      protocolFixture.passphrase,
    ),
  ).toEqual(expectedProtocolResults.backupPlaintext);

  // Mobile encrypts -> Web decrypts (proving zero data corruption across platforms)
  const mobileWrapped = await mobileEngine.wrapVaultKey({
    passphrase: "mobile-to-web-test-passphrase",
    vaultKey,
    vaultId: protocolFixture.masterEnvelope.vaultId,
    keyRevision: 1,
    purpose: "master",
  });
  expect(
    hex(await unwrapVaultKey("mobile-to-web-test-passphrase", mobileWrapped)),
  ).toBe(protocolFixture.vaultKeyHex);

  const mobileEncryptedObject = await mobileEngine.encryptObject({
    vaultKey,
    vaultId: protocolFixture.object.vaultId,
    generationId: protocolFixture.object.generationId,
    objectId: protocolFixture.object.objectId,
    kind: "record",
    revision: 4,
    plaintext: encodeUtf8('{"name":"Mobile Record"}'),
  });
  expect(decodeUtf8(await decryptObject(vaultKey, mobileEncryptedObject))).toBe(
    '{"name":"Mobile Record"}',
  );

  // Web encrypts -> Mobile decrypts
  const webWrapped = await wrapVaultKey({
    passphrase: "web-to-mobile-test-passphrase",
    vaultKey,
    vaultId: protocolFixture.masterEnvelope.vaultId,
    keyRevision: 2,
    purpose: "recovery",
  });
  expect(
    hex(
      await mobileEngine.unwrapVaultKey(
        "web-to-mobile-test-passphrase",
        webWrapped,
      ),
    ),
  ).toBe(protocolFixture.vaultKeyHex);

  const webEncryptedObject = await encryptObject({
    vaultKey,
    vaultId: protocolFixture.object.vaultId,
    generationId: protocolFixture.object.generationId,
    objectId: protocolFixture.object.objectId,
    kind: "folder",
    revision: 2,
    plaintext: encodeUtf8('{"name":"Web Folder"}'),
  });
  expect(
    decodeUtf8(await mobileEngine.decryptObject(vaultKey, webEncryptedObject)),
  ).toBe('{"name":"Web Folder"}');
}, 60_000);
