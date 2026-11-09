import { describe, expect, it } from "vitest";
import { decryptAesGcm, encryptAesGcm } from "../../../src/core/crypto/aead";
import {
  decodeBase64Url,
  encodeBase64Url,
  encodeUtf8,
} from "../../../src/core/crypto/encoding";
import {
  defaultKdfParameters,
  generationIdSchema,
  objectIdSchema,
  vaultIdSchema,
} from "../../../src/core/crypto/protocol";
import {
  decryptObject,
  encryptObject,
  unwrapVaultKey,
  wrapVaultKey,
} from "../../../src/core/crypto/vault";

const vaultId = vaultIdSchema.parse("7d39b319-20a5-4e3d-bdee-57b6a3f24365");
const generationId = generationIdSchema.parse(
  "b82a9464-b17d-423f-885b-aeb6bca7772e",
);

describe("crypto encoding", () => {
  it("round-trips Unicode and base64url without padding", () => {
    const bytes = encodeUtf8("密码库 🔐");
    expect(decodeBase64Url(encodeBase64Url(bytes))).toEqual(bytes);
    expect(encodeBase64Url(new Uint8Array([251, 255]))).toBe("-_8");
  });

  it("rejects invalid UTF-16 surrogate input", () => {
    expect(() => encodeUtf8("\ud800")).toThrow("valid Unicode");
  });
});

describe("AES-GCM", () => {
  it("rejects changes to the associated data", async () => {
    const key = await crypto.subtle.importKey(
      "raw",
      new Uint8Array(32),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
    const nonce = new Uint8Array(12).fill(1);
    const ciphertext = await encryptAesGcm(
      key,
      encodeUtf8("secret"),
      nonce,
      encodeUtf8("record:1"),
    );
    await expect(
      decryptAesGcm(key, ciphertext, nonce, encodeUtf8("record:2")),
    ).rejects.toThrow();
  });
});

describe("versioned vault envelopes", () => {
  it("wraps a vault key and safely rejects a wrong password", async () => {
    const vaultKey = new Uint8Array(32).fill(7);
    const envelope = await wrapVaultKey({
      passphrase: "fixture-password",
      vaultKey,
      vaultId,
      keyRevision: 1,
      purpose: "master",
      kdf: defaultKdfParameters,
    });
    expect(await unwrapVaultKey("fixture-password", envelope)).toEqual(
      vaultKey,
    );
    await expect(
      unwrapVaultKey("incorrect-password", envelope),
    ).rejects.toThrow();
    await expect(
      unwrapVaultKey("fixture-password", { ...envelope, keyRevision: 2 }),
    ).rejects.toThrow();
  }, 30_000);

  it("encrypts object bytes and authenticates their vault identity", async () => {
    const vaultKey = new Uint8Array(32).fill(9);
    const encrypted = await encryptObject({
      vaultKey,
      vaultId,
      generationId,
      objectId: objectIdSchema.parse("fixture-record"),
      kind: "record",
      revision: 1,
      plaintext: encodeUtf8("虚构记录"),
    });
    expect(
      new TextDecoder().decode(await decryptObject(vaultKey, encrypted)),
    ).toBe("虚构记录");
    await expect(
      decryptObject(vaultKey, { ...encrypted, generationId: vaultId }),
    ).rejects.toThrow();
  });
});
