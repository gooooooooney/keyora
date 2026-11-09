import { expect, it } from "vitest";
import {
  decodeBase64Url,
  encodeBase64Url,
  encodeUtf8,
} from "../../../src/core/crypto/encoding";
import {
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

it("unwraps with the recovery secret and rejects email knowledge and purpose substitution", async () => {
  const vaultKey = new Uint8Array(32).fill(3);
  const envelope = await wrapVaultKey({
    passphrase: "fictional-random-recovery-secret",
    vaultKey,
    vaultId,
    keyRevision: 1,
    purpose: "recovery",
  });
  expect(
    await unwrapVaultKey("fictional-random-recovery-secret", envelope),
  ).toEqual(vaultKey);
  await expect(
    unwrapVaultKey("fictional@example.invalid", envelope),
  ).rejects.toThrow();
  await expect(
    unwrapVaultKey("fictional-random-recovery-secret", {
      ...envelope,
      purpose: "master",
    }),
  ).rejects.toThrow();
}, 30_000);

it("authenticates every object identity field and rejects altered ciphertext and nonce", async () => {
  const vaultKey = new Uint8Array(32).fill(4);
  const encrypted = await encryptObject({
    vaultKey,
    vaultId,
    generationId,
    objectId: objectIdSchema.parse("fictional"),
    kind: "record",
    revision: 1,
    plaintext: encodeUtf8("fictional-secret"),
  });
  const ciphertext = decodeBase64Url(encrypted.ciphertext);
  ciphertext[0] = (ciphertext[0] ?? 0) ^ 1;
  const nonce = decodeBase64Url(encrypted.nonce);
  nonce[0] = (nonce[0] ?? 0) ^ 1;
  for (const changed of [
    { ...encrypted, vaultId: "086bf33d-27a9-4f3a-b2ab-9e7c224bd20b" },
    { ...encrypted, generationId: "951f0cc3-30d6-4a16-b6b5-d2085b894d3b" },
    { ...encrypted, objectId: "another-fictional-object" },
    { ...encrypted, kind: "folder" },
    { ...encrypted, revision: 2 },
    { ...encrypted, ciphertext: encodeBase64Url(ciphertext) },
    { ...encrypted, nonce: encodeBase64Url(nonce) },
  ]) {
    await expect(decryptObject(vaultKey, changed)).rejects.toThrow();
  }
});
