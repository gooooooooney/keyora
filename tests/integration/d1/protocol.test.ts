import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import migration from "../../../migrations/0001_p03.sql?raw";
import {
  accountIdSchema,
  encryptedObjectSchema,
  generationIdSchema,
  objectIdSchema,
  vaultIdSchema,
} from "../../../src/core/crypto/protocol";
import {
  consumeOneTimeCredential,
  recordCredentialFailure,
} from "../../../src/worker/db/credentials";
import {
  commitObjectMutation,
  RequestIdReuseError,
  VaultConflictError,
} from "../../../src/worker/db/mutations";
import {
  commitRestoreGeneration,
  createRestoreGeneration,
  freezeRestoreGeneration,
  RestoreStateError,
  uploadRestoreChunk,
} from "../../../src/worker/db/restore";
import { readVaultSnapshot } from "../../../src/worker/db/snapshot";

const accountA = accountIdSchema.parse("64ec4590-0c3f-4a43-a3d2-93f9f5655148");
const accountB = accountIdSchema.parse("519dca66-1660-42ae-bfa8-d284d7056491");
const vaultA = vaultIdSchema.parse("7d39b319-20a5-4e3d-bdee-57b6a3f24365");
const generationA = generationIdSchema.parse(
  "b82a9464-b17d-423f-885b-aeb6bca7772e",
);
const vaultB = vaultIdSchema.parse("086bf33d-27a9-4f3a-b2ab-9e7c224bd20b");
const generationB = generationIdSchema.parse(
  "951f0cc3-30d6-4a16-b6b5-d2085b894d3b",
);
const fixtureCiphertext = "AAAAAAAAAAAAAAAAAAAAAA";
const fixtureNonce = "AAAAAAAAAAAAAAAA";

function encryptedObject(input: {
  vaultId?: typeof vaultA;
  generationId: ReturnType<typeof generationIdSchema.parse>;
  objectId: string;
  revision: number;
}) {
  return encryptedObjectSchema.parse({
    version: 1,
    cipher: "AES-256-GCM",
    vaultId: input.vaultId ?? vaultA,
    generationId: input.generationId,
    objectId: objectIdSchema.parse(input.objectId),
    kind: "record",
    revision: input.revision,
    nonce: fixtureNonce,
    ciphertext: fixtureCiphertext,
  });
}

function mutation(input: {
  requestId?: string;
  vaultId?: typeof vaultA;
  generationId?: ReturnType<typeof generationIdSchema.parse>;
  objectId?: string;
  expectedVaultRevision?: number;
  expectedObjectRevision?: number | null;
  ciphertext?: string;
}) {
  return {
    requestId: input.requestId ?? crypto.randomUUID(),
    expectedVaultRevision: input.expectedVaultRevision ?? 0,
    expectedKeyRevision: 1,
    expectedObjectRevision: input.expectedObjectRevision ?? 1,
    object: {
      ...encryptedObject({
        vaultId: input.vaultId,
        generationId: input.generationId ?? generationA,
        objectId: input.objectId ?? "record-a",
        revision: (input.expectedObjectRevision ?? 1) + 1,
      }),
      ciphertext: input.ciphertext ?? fixtureCiphertext,
    },
  };
}

async function seedVault(input: {
  accountId: typeof accountA | typeof accountB;
  vaultId: typeof vaultA | typeof vaultB;
  generationId: typeof generationA | typeof generationB;
  objectId: string;
}) {
  await env.KEYORA_DB.batch([
    env.KEYORA_DB.prepare(
      "INSERT INTO generations (vault_id, generation_id, state, created_at) VALUES (?, ?, 'current', 1)",
    ).bind(input.vaultId, input.generationId),
    env.KEYORA_DB.prepare(
      "INSERT INTO vaults (account_id, vault_id, active_generation_id, vault_revision, key_revision) VALUES (?, ?, ?, 0, 1)",
    ).bind(input.accountId, input.vaultId, input.generationId),
    env.KEYORA_DB.prepare(
      "INSERT INTO vault_objects (vault_id, generation_id, object_id, kind, object_revision, nonce, ciphertext) VALUES (?, ?, ?, 'record', 1, ?, ?)",
    ).bind(
      input.vaultId,
      input.generationId,
      input.objectId,
      fixtureNonce,
      fixtureCiphertext,
    ),
  ]);
}

beforeAll(async () => {
  for (const statement of migration
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean)) {
    await env.KEYORA_DB.prepare(statement).run();
  }
});

beforeEach(async () => {
  await env.KEYORA_DB.batch([
    env.KEYORA_DB.prepare("DELETE FROM restore_chunks"),
    env.KEYORA_DB.prepare("DELETE FROM mutation_receipts"),
    env.KEYORA_DB.prepare("DELETE FROM vault_objects"),
    env.KEYORA_DB.prepare("DELETE FROM vaults"),
    env.KEYORA_DB.prepare("DELETE FROM generations"),
    env.KEYORA_DB.prepare("DELETE FROM transaction_guards"),
    env.KEYORA_DB.prepare("DELETE FROM one_time_credentials"),
  ]);
  await seedVault({
    accountId: accountA,
    vaultId: vaultA,
    generationId: generationA,
    objectId: "record-a",
  });
  await seedVault({
    accountId: accountB,
    vaultId: vaultB,
    generationId: generationB,
    objectId: "record-b",
  });
});

describe("local D1 mutation invariants", () => {
  it("scopes a single-query snapshot by account and makes same-request retries idempotent", async () => {
    const before = await readVaultSnapshot(env.KEYORA_DB, accountA);
    expect(before).toMatchObject({
      vaultId: vaultA,
      generationId: generationA,
      vaultRevision: 0,
    });
    expect(before?.objects.map((object) => object.objectId)).toEqual([
      "record-a",
    ]);
    expect(await readVaultSnapshot(env.KEYORA_DB, accountB)).toMatchObject({
      vaultId: vaultB,
    });

    const command = mutation({
      requestId: "a55bc7fd-e3e1-4dbf-8e99-965844f810e6",
    });
    const first = await commitObjectMutation(env.KEYORA_DB, accountA, command);
    const retry = await commitObjectMutation(env.KEYORA_DB, accountA, command);
    expect(retry).toEqual(first);
    expect(await readVaultSnapshot(env.KEYORA_DB, accountA)).toMatchObject({
      vaultRevision: 1,
      objects: [{ objectId: "record-a", revision: 2 }],
    });
    await expect(
      commitObjectMutation(env.KEYORA_DB, accountA, {
        ...command,
        object: { ...command.object, ciphertext: "BBBBBBBBBBBBBBBBBBBBBB" },
      }),
    ).rejects.toBeInstanceOf(RequestIdReuseError);
  });

  it("allows at most one commit from the same old vault and object revisions", async () => {
    const outcomes = await Promise.allSettled([
      commitObjectMutation(
        env.KEYORA_DB,
        accountA,
        mutation({ requestId: "bd08f70b-2b34-466a-864f-f51d29d2b391" }),
      ),
      commitObjectMutation(
        env.KEYORA_DB,
        accountA,
        mutation({
          requestId: "1952e78a-dff4-4791-b5dc-78fdc8f92694",
          ciphertext: "BBBBBBBBBBBBBBBBBBBBBB",
        }),
      ),
    ]);
    expect(
      outcomes.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      outcomes.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    expect(await readVaultSnapshot(env.KEYORA_DB, accountA)).toMatchObject({
      vaultRevision: 1,
    });
  });

  it("rolls back the object, revision, and receipt when a later batch statement fails", async () => {
    await env.KEYORA_DB.exec(
      "CREATE TRIGGER reject_object_update BEFORE UPDATE ON vault_objects BEGIN SELECT RAISE(ABORT, 'injected failure'); END;",
    );
    await expect(
      commitObjectMutation(
        env.KEYORA_DB,
        accountA,
        mutation({ requestId: "b0998a84-4c43-45f7-a231-fd59bba75ec1" }),
      ),
    ).rejects.toThrow();
    await env.KEYORA_DB.exec("DROP TRIGGER reject_object_update;");
    expect(await readVaultSnapshot(env.KEYORA_DB, accountA)).toMatchObject({
      vaultRevision: 0,
      objects: [
        { objectId: "record-a", revision: 1, ciphertext: fixtureCiphertext },
      ],
    });
    const receipts = await env.KEYORA_DB.prepare(
      "SELECT COUNT(*) AS count FROM mutation_receipts",
    ).first<{ count: number }>();
    expect(receipts?.count).toBe(0);
  });
});

describe("local D1 restore generations", () => {
  async function stagedRestore() {
    const newGeneration = generationIdSchema.parse(
      "5f390ad1-e219-44e6-bdd7-39b6d5bf0dc0",
    );
    const created = await createRestoreGeneration(
      env.KEYORA_DB,
      accountA,
      newGeneration,
      2,
    );
    const item = encryptedObject({
      generationId: newGeneration,
      objectId: "restore-item",
      revision: 1,
    });
    await uploadRestoreChunk(
      env.KEYORA_DB,
      accountA,
      newGeneration,
      "chunk-1",
      0,
      [item],
    );
    const frozen = await freezeRestoreGeneration(
      env.KEYORA_DB,
      accountA,
      newGeneration,
    );
    return { newGeneration, created, item, frozen };
  }

  it("makes identical chunks idempotent and rejects changed content under the same chunk ID", async () => {
    const newGeneration = generationIdSchema.parse(
      "5f390ad1-e219-44e6-bdd7-39b6d5bf0dc0",
    );
    await createRestoreGeneration(env.KEYORA_DB, accountA, newGeneration, 2);
    const item = encryptedObject({
      generationId: newGeneration,
      objectId: "restore-item",
      revision: 1,
    });
    const first = await uploadRestoreChunk(
      env.KEYORA_DB,
      accountA,
      newGeneration,
      "chunk-1",
      0,
      [item],
    );
    expect(
      await uploadRestoreChunk(
        env.KEYORA_DB,
        accountA,
        newGeneration,
        "chunk-1",
        0,
        [item],
      ),
    ).toEqual(first);
    await expect(
      uploadRestoreChunk(env.KEYORA_DB, accountA, newGeneration, "chunk-1", 1, [
        { ...item, ciphertext: "BBBBBBBBBBBBBBBBBBBBBB" },
      ]),
    ).rejects.toBeInstanceOf(RestoreStateError);
    await expect(
      uploadRestoreChunk(env.KEYORA_DB, accountB, newGeneration, "chunk-2", 1, [
        item,
      ]),
    ).rejects.toThrow();
  });

  it("rolls back a chunk receipt and staging revision when an object ID repeats across chunks", async () => {
    const newGeneration = generationIdSchema.parse(
      "5f390ad1-e219-44e6-bdd7-39b6d5bf0dc0",
    );
    await createRestoreGeneration(env.KEYORA_DB, accountA, newGeneration, 2);
    const item = encryptedObject({
      generationId: newGeneration,
      objectId: "restore-item",
      revision: 1,
    });
    await uploadRestoreChunk(
      env.KEYORA_DB,
      accountA,
      newGeneration,
      "chunk-1",
      0,
      [item],
    );
    await expect(
      uploadRestoreChunk(env.KEYORA_DB, accountA, newGeneration, "chunk-2", 1, [
        item,
      ]),
    ).rejects.toThrow();
    const revision = await env.KEYORA_DB.prepare(
      "SELECT staging_revision FROM generations WHERE generation_id = ?",
    )
      .bind(newGeneration)
      .first<{ staging_revision: number }>();
    const chunks = await env.KEYORA_DB.prepare(
      "SELECT COUNT(*) AS count FROM restore_chunks WHERE generation_id = ?",
    )
      .bind(newGeneration)
      .first<{ count: number }>();
    expect(revision?.staging_revision).toBe(1);
    expect(chunks?.count).toBe(1);
  });

  it("keeps the active generation unchanged when edits race the frozen restore", async () => {
    const staged = await stagedRestore();
    await commitObjectMutation(
      env.KEYORA_DB,
      accountA,
      mutation({ requestId: "5d20163c-044a-4019-bf47-f14b5cc38610" }),
    );
    await expect(
      commitRestoreGeneration(env.KEYORA_DB, accountA, {
        requestId: "2f0a7613-31b6-4c3c-b56d-4db4f835bb7d",
        generationId: staged.newGeneration,
        expectedVaultRevision: staged.created.expectedVaultRevision,
        expectedKeyRevision: staged.created.expectedKeyRevision,
      }),
    ).rejects.toBeInstanceOf(VaultConflictError);
    expect(await readVaultSnapshot(env.KEYORA_DB, accountA)).toMatchObject({
      generationId: generationA,
      vaultRevision: 1,
    });
  });

  it("switches the active generation atomically and rejects old-generation writes", async () => {
    const staged = await stagedRestore();
    const commit = {
      requestId: "2f0a7613-31b6-4c3c-b56d-4db4f835bb7d",
      generationId: staged.newGeneration,
      expectedVaultRevision: staged.created.expectedVaultRevision,
      expectedKeyRevision: staged.created.expectedKeyRevision,
    };
    const result = await commitRestoreGeneration(
      env.KEYORA_DB,
      accountA,
      commit,
    );
    expect(
      await commitRestoreGeneration(env.KEYORA_DB, accountA, commit),
    ).toEqual(result);
    expect(await readVaultSnapshot(env.KEYORA_DB, accountA)).toMatchObject({
      generationId: staged.newGeneration,
      vaultRevision: 1,
      objects: [{ objectId: "restore-item", revision: 1 }],
    });
    await expect(
      commitObjectMutation(
        env.KEYORA_DB,
        accountA,
        mutation({ expectedVaultRevision: 1, generationId: generationA }),
      ),
    ).rejects.toBeInstanceOf(VaultConflictError);
  });
});

describe("one-time D1 credential operations", () => {
  it("consumes a credential once under concurrent calls", async () => {
    const credentialId = "cf7ddcf8-a8b2-4e75-b4ec-3d95ce306d40";
    await env.KEYORA_DB.prepare(
      "INSERT INTO one_time_credentials (credential_id, account_id, expires_at) VALUES (?, ?, ?)",
    )
      .bind(credentialId, accountA, Date.now() + 60_000)
      .run();
    const results = await Promise.all([
      consumeOneTimeCredential(env.KEYORA_DB, credentialId),
      consumeOneTimeCredential(env.KEYORA_DB, credentialId),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("caps concurrent verification failures", async () => {
    const credentialId = "3daf0d51-c05c-4949-b948-6172f23ee1aa";
    await env.KEYORA_DB.prepare(
      "INSERT INTO one_time_credentials (credential_id, account_id, expires_at) VALUES (?, ?, ?)",
    )
      .bind(credentialId, accountA, Date.now() + 60_000)
      .run();
    const counts = await Promise.all(
      Array.from({ length: 8 }, () =>
        recordCredentialFailure(env.KEYORA_DB, credentialId),
      ),
    );
    expect(counts.filter((count) => count !== null)).toHaveLength(5);
    const row = await env.KEYORA_DB.prepare(
      "SELECT failed_attempts FROM one_time_credentials WHERE credential_id = ?",
    )
      .bind(credentialId)
      .first<{ failed_attempts: number }>();
    expect(row?.failed_attempts).toBe(5);
  });
});
