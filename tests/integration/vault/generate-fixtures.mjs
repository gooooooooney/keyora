import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporary = await mkdtemp(join(tmpdir(), "keyora-p05-fixtures-"));
try {
  const modulePath = join(temporary, "crypto.mjs");
  await build({
    entryPoints: ["src/core/crypto/vault.ts"],
    outfile: modulePath,
    bundle: true,
    platform: "node",
    format: "esm",
  });
  const { wrapVaultKey } = await import(pathToFileURL(modulePath).href);
  const masterPassword = "fictional-p05-master-secret-marker";
  const recoveryPassword = "fictional-p05-recovery-secret-marker";
  const vaultKey = Uint8Array.from({ length: 32 }, (_, index) => index);
  async function creation(vaultId, generationId, requestId) {
    return {
      requestId,
      vaultId,
      generationId,
      masterEnvelope: await wrapVaultKey({
        passphrase: masterPassword,
        vaultKey,
        vaultId,
        keyRevision: 1,
        purpose: "master",
      }),
      recoveryEnvelope: await wrapVaultKey({
        passphrase: recoveryPassword,
        vaultKey,
        vaultId,
        keyRevision: 1,
        purpose: "recovery",
      }),
    };
  }
  const fixture = {
    masterPassword,
    recoveryPassword,
    vaultKeyHex: Array.from(vaultKey, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
    command: await creation(
      "3fdf4c1e-0380-4b84-9f5f-a96e18fce9c6",
      "c16608ea-8bda-4157-8d06-80ebfd97b3e5",
      "e47ba2bd-28bb-4de7-b51f-9556a74e52a5",
    ),
    otherCommand: await creation(
      "a09526e6-2653-4fca-8017-f2b089e5c9a2",
      "ef0543dc-b258-4a5b-ae22-709d60daa921",
      "5f7b65ae-fb3d-4a54-ab0f-2aee4ef7bdb1",
    ),
  };
  await writeFile(
    "tests/integration/vault/fixtures/encrypted-vaults.json",
    `${JSON.stringify(fixture, null, 2)}\n`,
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
