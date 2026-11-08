import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, it } from "vitest";
import migration from "../../../migrations/0001_p03.sql?raw";
import {
  accountIdSchema,
  encryptedObjectSchema,
  generationIdSchema,
  vaultIdSchema,
} from "../../../src/core/crypto/protocol";
import {
  commitObjectMutation,
  VaultConflictError,
} from "../../../src/worker/db/mutations";
import {
  createRestoreGeneration,
  freezeRestoreGeneration,
  uploadRestoreChunk,
} from "../../../src/worker/db/restore";
import { readVaultSnapshot } from "../../../src/worker/db/snapshot";

const owners = [
  {
    accountId: accountIdSchema.parse("64ec4590-0c3f-4a43-a3d2-93f9f5655148"),
    vaultId: vaultIdSchema.parse("7d39b319-20a5-4e3d-bdee-57b6a3f24365"),
    generationId: generationIdSchema.parse(
      "b82a9464-b17d-423f-885b-aeb6bca7772e",
    ),
  },
  {
    accountId: accountIdSchema.parse("519dca66-1660-42ae-bfa8-d284d7056491"),
    vaultId: vaultIdSchema.parse("086bf33d-27a9-4f3a-b2ab-9e7c224bd20b"),
    generationId: generationIdSchema.parse(
      "951f0cc3-30d6-4a16-b6b5-d2085b894d3b",
    ),
  },
] as const;
const owner = owners[0];
const staged = generationIdSchema.parse("8536f4de-45b1-4afb-9027-c3ea63ff03a4");

function object(vaultId = owner.vaultId, generationId = owner.generationId) {
  return encryptedObjectSchema.parse({
    version: 1,
    cipher: "AES-256-GCM",
    vaultId,
    generationId,
    objectId: "fictional-object",
    kind: "record",
    revision: 1,
    nonce: "AAAAAAAAAAAAAAAA",
    ciphertext: "AAAAAAAAAAAAAAAAAAAAAA",
  });
}

beforeAll(async () => {
  for (const statement of migration
    .split(";")
    .map((sql) => sql.trim())
    .filter(Boolean)) {
    await env.KEYORA_DB.prepare(statement).run();
  }
});

beforeEach(async () => {
  for (const table of [
    "restore_chunks",
    "mutation_receipts",
    "vault_objects",
    "vaults",
    "generations",
    "transaction_guards",
  ]) {
    await env.KEYORA_DB.prepare(`DELETE FROM ${table}`).run();
  }
  for (const item of owners) {
    await env.KEYORA_DB.batch([
      env.KEYORA_DB.prepare(
        "INSERT INTO generations (vault_id, generation_id, state, created_at) VALUES (?, ?, 'current', 1)",
      ).bind(item.vaultId, item.generationId),
      env.KEYORA_DB.prepare(
        "INSERT INTO vaults (account_id, vault_id, active_generation_id, vault_revision, key_revision) VALUES (?, ?, ?, 0, 1)",
      ).bind(item.accountId, item.vaultId, item.generationId),
    ]);
  }
});

it("creates an absent object only when expectedObjectRevision is null", async () => {
  await commitObjectMutation(env.KEYORA_DB, owner.accountId, {
    requestId: crypto.randomUUID(),
    expectedVaultRevision: 0,
    expectedKeyRevision: 1,
    expectedObjectRevision: null,
    object: object(),
  });
  expect(await readVaultSnapshot(env.KEYORA_DB, owner.accountId)).toMatchObject(
    {
      vaultRevision: 1,
      objects: [{ objectId: "fictional-object", revision: 1 }],
    },
  );
});

it("rejects an update to an absent object and leaves the vault unchanged", async () => {
  const before = await readVaultSnapshot(env.KEYORA_DB, owner.accountId);
  await expect(
    commitObjectMutation(env.KEYORA_DB, owner.accountId, {
      requestId: crypto.randomUUID(),
      expectedVaultRevision: 0,
      expectedKeyRevision: 1,
      expectedObjectRevision: 1,
      object: { ...object(), revision: 2 },
    }),
  ).rejects.toBeInstanceOf(VaultConflictError);
  expect(await readVaultSnapshot(env.KEYORA_DB, owner.accountId)).toEqual(
    before,
  );
});

it("rejects writing to another account's vault", async () => {
  await expect(
    commitObjectMutation(env.KEYORA_DB, owners[1].accountId, {
      requestId: crypto.randomUUID(),
      expectedVaultRevision: 0,
      expectedKeyRevision: 1,
      expectedObjectRevision: null,
      object: object(),
    }),
  ).rejects.toBeInstanceOf(VaultConflictError);
  expect(await readVaultSnapshot(env.KEYORA_DB, owner.accountId)).toMatchObject(
    { vaultRevision: 0, objects: [] },
  );
});

it("keeps identical generation and chunk IDs isolated between accounts", async () => {
  for (const item of owners) {
    await createRestoreGeneration(env.KEYORA_DB, item.accountId, staged);
    const result = await uploadRestoreChunk(
      env.KEYORA_DB,
      item.accountId,
      staged,
      "same-chunk",
      0,
      [object(item.vaultId, staged)],
    );
    expect(result).toMatchObject({ stagingRevision: 1, objectCount: 1 });
    const frozen = await freezeRestoreGeneration(
      env.KEYORA_DB,
      item.accountId,
      staged,
    );
    expect(frozen.objectCount).toBe(1);
  }
});

it("retries staging creation after a lost response without creating another generation", async () => {
  const first = await createRestoreGeneration(
    env.KEYORA_DB,
    owner.accountId,
    staged,
  );
  await expect(
    createRestoreGeneration(env.KEYORA_DB, owner.accountId, staged),
  ).resolves.toEqual(first);
});

it("accepts the advertised maximum of 100 objects in one restore chunk locally", async () => {
  await createRestoreGeneration(env.KEYORA_DB, owner.accountId, staged);
  const objects = Array.from({ length: 100 }, (_, index) => ({
    ...object(owner.vaultId, staged),
    objectId: `fictional-${index}`,
  }));
  await expect(
    uploadRestoreChunk(
      env.KEYORA_DB,
      owner.accountId,
      staged,
      "max-chunk",
      0,
      objects,
    ),
  ).resolves.toMatchObject({ objectCount: 100 });
  expect(
    (await freezeRestoreGeneration(env.KEYORA_DB, owner.accountId, staged))
      .objectCount,
  ).toBe(100);
});
