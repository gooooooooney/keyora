import type { BrowserContext } from "@playwright/test";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

export async function lockedVault(context: BrowserContext) {
  await context.route("**/api/v1/vault", (route) =>
    route.fulfill({
      json: {
        vaultId: fixture.command.vaultId,
        generationId: fixture.command.generationId,
        vaultRevision: 0,
        keyRevision: 1,
        masterEnvelope: fixture.command.masterEnvelope,
        recoveryEnvelope: fixture.command.recoveryEnvelope,
        objects: [],
        trash: [],
      },
    }),
  );
}
