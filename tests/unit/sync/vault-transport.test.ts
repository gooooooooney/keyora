import { expect, it } from "vitest";
import { createVaultTransport } from "../../../src/adapters/http/vault/client";
import { createVaultSchema } from "../../../src/contracts/vault";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

it.each([400, 403, 404, 422])(
  "classifies HTTP %s as a definite rejected write",
  async (status) => {
    const transport = createVaultTransport(
      async () => new Response("{}", { status }),
    );
    await expect(
      transport.create(createVaultSchema.parse(fixture.command)),
    ).rejects.toMatchObject({ kind: "invalid" });
  },
);
it("keeps server or transport failure after dispatch uncertain", async () => {
  const command = createVaultSchema.parse(fixture.command);
  await expect(
    createVaultTransport(
      async () => new Response("{}", { status: 503 }),
    ).create(command),
  ).rejects.toMatchObject({ kind: "unknown" });
  await expect(
    createVaultTransport(async () => {
      throw new TypeError("offline");
    }).create(command),
  ).rejects.toMatchObject({ kind: "unknown" });
});
it("distinguishes a missing receipt from failed reads and revoked authentication", async () => {
  expect(
    await createVaultTransport(
      async () => new Response("{}", { status: 404 }),
    ).receipt(crypto.randomUUID()),
  ).toBeNull();
  await expect(
    createVaultTransport(async () => {
      throw new TypeError("offline");
    }).snapshot(),
  ).rejects.toMatchObject({ kind: "unavailable" });
  await expect(
    createVaultTransport(
      async () => new Response("{}", { status: 401 }),
    ).snapshot(),
  ).rejects.toMatchObject({ kind: "expired" });
});
