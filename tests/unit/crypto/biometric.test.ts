import { expect, it } from "vitest";
import { randomBytes } from "../../../src/core/crypto/aead";
import {
  unwrapVaultKeyFromBiometric,
  wrapVaultKeyForBiometric,
} from "../../../src/core/crypto/biometric";
import { encodeBase64Url } from "../../../src/core/crypto/encoding";
import {
  generationIdSchema,
  vaultIdSchema,
} from "../../../src/core/crypto/protocol";

const vaultId = vaultIdSchema.parse("11111111-1111-4111-8111-111111111111");
const generationId = generationIdSchema.parse(
  "22222222-2222-4222-8222-222222222222",
);
const credentialId = encodeBase64Url(randomBytes(32));

it("wraps and unwraps a 32-byte vault key for both PRF and UV-key modes", async () => {
  for (const mode of ["webauthn-prf", "webauthn-uv-key"] as const) {
    const secret = randomBytes(32);
    const vaultKey = randomBytes(32);
    const envelope = await wrapVaultKeyForBiometric({
      secret,
      vaultKey,
      mode,
      accountEmail: "  MacUser@Example.COM ",
      credentialId,
      vaultId,
      generationId,
      keyRevision: 2,
    });
    expect(envelope.accountEmail).toBe("macuser@example.com");
    expect(envelope.mode).toBe(mode);
    const unwrapped = await unwrapVaultKeyFromBiometric(secret, envelope);
    expect(unwrapped).toEqual(vaultKey);
  }
});

it("rejects wrong secret and any tampered AAD metadata", async () => {
  const secret = randomBytes(32);
  const wrongSecret = randomBytes(32);
  const vaultKey = randomBytes(32);
  const envelope = await wrapVaultKeyForBiometric({
    secret,
    vaultKey,
    mode: "webauthn-prf",
    accountEmail: "mac@example.com",
    credentialId,
    vaultId,
    generationId,
    keyRevision: 1,
  });

  await expect(
    unwrapVaultKeyFromBiometric(wrongSecret, envelope),
  ).rejects.toThrow();

  const tamperedCases = [
    { ...envelope, mode: "webauthn-uv-key" as const },
    { ...envelope, accountEmail: "other@example.com" },
    { ...envelope, credentialId: encodeBase64Url(randomBytes(32)) },
    {
      ...envelope,
      vaultId: vaultIdSchema.parse("33333333-3333-4333-8333-333333333333"),
    },
    {
      ...envelope,
      generationId: generationIdSchema.parse(
        "44444444-4444-4444-8444-444444444444",
      ),
    },
    { ...envelope, keyRevision: 2 },
    { ...envelope, salt: encodeBase64Url(randomBytes(16)) },
    { ...envelope, nonce: encodeBase64Url(randomBytes(12)) },
  ];

  for (const tampered of tamperedCases) {
    await expect(
      unwrapVaultKeyFromBiometric(secret, tampered),
    ).rejects.toThrow();
  }
});
