import { expect, it } from "vitest";
import { createVaultSchema } from "../../../src/contracts/vault";
import { unwrapVaultKey } from "../../../src/core/crypto/vault";
import fixtures from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

it("decrypts the exact HTTP integration master and recovery envelopes with their fictional passphrases", async () => {
  const expected = Uint8Array.from(
    fixtures.vaultKeyHex.match(/../g) ?? [],
    (part) => Number.parseInt(part, 16),
  );
  for (const raw of [fixtures.command, fixtures.otherCommand]) {
    const command = createVaultSchema.parse(raw);
    expect(
      await unwrapVaultKey(fixtures.masterPassword, command.masterEnvelope),
    ).toEqual(expected);
    expect(
      await unwrapVaultKey(fixtures.recoveryPassword, command.recoveryEnvelope),
    ).toEqual(expected);
  }
});
