import type {
  D1Database,
  D1PreparedStatement,
} from "@cloudflare/workers-types";
import { z } from "zod";
import {
  restoreResultSchema,
  type trashMetadataSchema,
  VAULT_LIMITS,
} from "../../contracts/vault";
import { encodeUtf8 } from "../../core/crypto/encoding";
import {
  type AccountId,
  type EncryptedObject,
  encryptedObjectSchema,
  type GenerationId,
  generationIdSchema,
} from "../../core/crypto/protocol";
import {
  clearTransactionGuard,
  guardedBatch,
  sha256Hex,
  transactionGuard,
} from "./guards";
import { RequestIdReuseError, VaultConflictError } from "./mutations";

const restoreStateSchema = z
  .object({
    vault_id: z.string().uuid(),
    generation_id: generationIdSchema,
    state: z.enum(["current", "uploading", "frozen", "retired", "aborted"]),
    expected_vault_revision: z.number().int().nonnegative(),
    expected_key_revision: z.number().int().positive(),
    staging_revision: z.number().int().nonnegative(),
    manifest_digest: z.string().nullable(),
  })
  .strict();

const chunkReceiptSchema = z
  .object({
    digest: z.string().length(64),
    object_count: z.number().int().positive(),
    staging_revision: z.number().int().positive(),
  })
  .strict();

export type RestoreCommitResult = z.infer<typeof restoreResultSchema>;

export class RestoreStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestoreStateError";
  }
}

function objectDigestInput(objects: EncryptedObject[]) {
  return JSON.stringify(
    [...objects]
      .sort((a, b) => a.objectId.localeCompare(b.objectId))
      .map((object) => [
        object.objectId,
        object.kind,
        object.revision,
        object.nonce,
        object.ciphertext,
      ]),
  );
}

async function restoreState(
  db: D1Database,
  accountId: AccountId,
  generationId: GenerationId,
) {
  const row = await db
    .prepare(
      "SELECT g.vault_id, g.generation_id, g.state, g.expected_vault_revision, g.expected_key_revision, g.staging_revision, g.manifest_digest FROM generations g JOIN vaults v ON v.vault_id = g.vault_id WHERE v.account_id = ? AND g.generation_id = ?",
    )
    .bind(accountId, generationId)
    .first();
  return row === null ? null : restoreStateSchema.parse(row);
}

export async function createRestoreGeneration(
  db: D1Database,
  accountId: AccountId,
  generationId: GenerationId,
  now = Date.now(),
  production = false,
): Promise<{
  generationId: GenerationId;
  expectedVaultRevision: number;
  expectedKeyRevision: number;
}> {
  const guardId = crypto.randomUUID();
  await guardedBatch(db, [
    db
      .prepare(
        "INSERT INTO generations (vault_id, generation_id, state, expected_vault_revision, expected_key_revision, created_at, transaction_marker) SELECT vault_id, ?, 'uploading', vault_revision, key_revision, ?, ? FROM vaults WHERE account_id = ? AND (? = 0 OR (SELECT COUNT(*) FROM generations g WHERE g.vault_id = vaults.vault_id AND g.state IN ('uploading','frozen')) < 4) ON CONFLICT (vault_id, generation_id) DO NOTHING",
      )
      .bind(generationId, now, guardId, accountId, Number(production)),
    transactionGuard(
      db,
      guardId,
      "EXISTS (SELECT 1 FROM generations g JOIN vaults v ON v.vault_id = g.vault_id WHERE v.account_id = ? AND g.generation_id = ? AND g.expected_vault_revision IS NOT NULL AND g.expected_key_revision IS NOT NULL)",
      [accountId, generationId],
    ),
    clearTransactionGuard(db, guardId),
    db
      .prepare(
        "UPDATE generations SET transaction_marker = NULL WHERE generation_id = ? AND transaction_marker = ?",
      )
      .bind(generationId, guardId),
  ]);
  const state = await restoreState(db, accountId, generationId);
  if (!state)
    throw new RestoreStateError("Restore generation was not created.");
  return {
    generationId,
    expectedVaultRevision: state.expected_vault_revision,
    expectedKeyRevision: state.expected_key_revision,
  };
}

export async function uploadRestoreChunk(
  db: D1Database,
  accountId: AccountId,
  generationId: GenerationId,
  chunkId: string,
  expectedStagingRevision: number,
  rawObjects: unknown,
  trash?: z.infer<typeof trashMetadataSchema>[],
): Promise<{
  generationId: GenerationId;
  chunkId: string;
  stagingRevision: number;
  objectCount: number;
}> {
  const objects = z
    .array(encryptedObjectSchema)
    .min(1)
    .max(100)
    .parse(rawObjects);
  if (objects.some((object) => object.generationId !== generationId))
    throw new TypeError(
      "Every chunk object must belong to the staging generation.",
    );
  if (new Set(objects.map((object) => object.objectId)).size !== objects.length)
    throw new TypeError("Restore chunk contains duplicate object IDs.");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(chunkId))
    throw new TypeError("Invalid restore chunk ID.");
  const ownerState = await restoreState(db, accountId, generationId);
  if (!ownerState)
    throw new RestoreStateError("Restore generation does not exist.");
  if (objects.some((object) => object.vaultId !== ownerState.vault_id))
    throw new TypeError("Every chunk object must belong to the target vault.");

  const metadata = new Map(trash?.map((item) => [item.objectId, item]));
  if (
    trash &&
    (metadata.size !== trash.length ||
      trash.some(
        (item) =>
          !objects.some(
            (object) =>
              object.objectId === item.objectId && object.kind === "record",
          ),
      ))
  )
    throw new TypeError("Invalid restore trash metadata.");
  if (
    trash &&
    objects.some(
      (object) => object.ciphertext.length > VAULT_LIMITS.objectCiphertextBytes,
    )
  )
    throw new RestoreStateError("Restore object exceeds capacity.");
  const digest = await sha256Hex(
    encodeUtf8(
      trash
        ? JSON.stringify([objectDigestInput(objects), trash])
        : objectDigestInput(objects),
    ),
  );
  const prior = await db
    .prepare(
      "SELECT digest, object_count, staging_revision FROM restore_chunks WHERE vault_id = ? AND generation_id = ? AND chunk_id = ?",
    )
    .bind(ownerState.vault_id, generationId, chunkId)
    .first();
  if (prior) {
    const receipt = chunkReceiptSchema.parse(prior);
    if (receipt.digest !== digest)
      throw new RestoreStateError(
        "Chunk ID was reused with different content.",
      );
    return {
      generationId,
      chunkId,
      stagingRevision: receipt.staging_revision,
      objectCount: receipt.object_count,
    };
  }

  const nextRevision = expectedStagingRevision + 1;
  const guardId = crypto.randomUUID();
  const maxBoundParameters = 100;
  const columnsPerObject = trash ? 9 : 7;
  const objectsPerInsert = Math.floor(maxBoundParameters / columnsPerObject);
  const objectStatements: D1PreparedStatement[] = [];
  for (let offset = 0; offset < objects.length; offset += objectsPerInsert) {
    const group = objects.slice(offset, offset + objectsPerInsert);
    const values = group
      .map(() =>
        trash ? "(?, ?, ?, ?, ?, ?, ?, ?, ?)" : "(?, ?, ?, ?, ?, ?, ?)",
      )
      .join(", ");
    objectStatements.push(
      db
        .prepare(
          `INSERT INTO vault_objects (vault_id, generation_id, object_id, kind, object_revision, nonce, ciphertext${trash ? ", deleted_at, purge_at" : ""}) VALUES ${values}`,
        )
        .bind(
          ...group.flatMap((object) => [
            object.vaultId,
            object.generationId,
            object.objectId,
            object.kind,
            object.revision,
            object.nonce,
            object.ciphertext,
            ...(trash
              ? [
                  metadata.get(object.objectId)?.deletedAt ?? null,
                  metadata.get(object.objectId)?.purgeAt ?? null,
                ]
              : []),
          ]),
        ),
    );
  }

  try {
    await guardedBatch(db, [
      db
        .prepare(
          "UPDATE generations SET staging_revision = staging_revision + 1, transaction_marker = ? WHERE generation_id = ? AND state = 'uploading' AND staging_revision = ? AND EXISTS (SELECT 1 FROM vaults WHERE vault_id = generations.vault_id AND account_id = ?)",
        )
        .bind(guardId, generationId, expectedStagingRevision, accountId),
      transactionGuard(
        db,
        guardId,
        "EXISTS (SELECT 1 FROM generations g JOIN vaults v ON v.vault_id = g.vault_id WHERE v.account_id = ? AND g.generation_id = ? AND g.state = 'uploading' AND g.staging_revision = ? AND g.transaction_marker = ?)",
        [accountId, generationId, nextRevision, guardId],
      ),
      clearTransactionGuard(db, guardId),
      db
        .prepare(
          "INSERT INTO restore_chunks (vault_id, generation_id, chunk_id, digest, object_count, staging_revision) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(
          ownerState.vault_id,
          generationId,
          chunkId,
          digest,
          objects.length,
          nextRevision,
        ),
      ...objectStatements,
      ...(trash
        ? [
            transactionGuard(
              db,
              guardId,
              "EXISTS (SELECT COUNT(*) FROM vault_objects WHERE vault_id = ? AND generation_id = ? HAVING COUNT(*) > 0 AND SUM(kind='record') <= ? AND SUM(kind='folder') <= ? AND SUM(length(ciphertext)) <= ?)",
              [
                ownerState.vault_id,
                generationId,
                VAULT_LIMITS.records,
                VAULT_LIMITS.folders,
                VAULT_LIMITS.activeCiphertextBytes,
              ],
            ),
            clearTransactionGuard(db, guardId),
          ]
        : []),
      db
        .prepare(
          "UPDATE generations SET transaction_marker = NULL WHERE generation_id = ? AND transaction_marker = ?",
        )
        .bind(generationId, guardId),
    ]);
    return {
      generationId,
      chunkId,
      stagingRevision: nextRevision,
      objectCount: objects.length,
    };
  } catch (error) {
    const racedReceipt = await db
      .prepare(
        "SELECT digest, object_count, staging_revision FROM restore_chunks WHERE vault_id = ? AND generation_id = ? AND chunk_id = ?",
      )
      .bind(ownerState.vault_id, generationId, chunkId)
      .first();
    if (racedReceipt) {
      const receipt = chunkReceiptSchema.parse(racedReceipt);
      if (receipt.digest !== digest)
        throw new RestoreStateError(
          "Chunk ID was reused with different content.",
        );
      return {
        generationId,
        chunkId,
        stagingRevision: receipt.staging_revision,
        objectCount: receipt.object_count,
      };
    }
    throw error;
  }
}

export async function freezeRestoreGeneration(
  db: D1Database,
  accountId: AccountId,
  generationId: GenerationId,
): Promise<{
  generationId: GenerationId;
  manifestDigest: string;
  objectCount: number;
}> {
  const state = await restoreState(db, accountId, generationId);
  if (!state) throw new RestoreStateError("Restore generation does not exist.");
  const objectsResult = await db
    .prepare(
      "SELECT object_id AS objectId, kind, object_revision AS revision, nonce, ciphertext FROM vault_objects WHERE vault_id = ? AND generation_id = ? ORDER BY object_id",
    )
    .bind(state.vault_id, generationId)
    .all();
  const objects = z
    .array(
      z.object({
        objectId: z.string(),
        kind: z.enum(["record", "folder"]),
        revision: z.number().int().positive(),
        nonce: z.string(),
        ciphertext: z.string(),
      }),
    )
    .parse(objectsResult.results);
  const manifestDigest = await sha256Hex(encodeUtf8(JSON.stringify(objects)));
  if (state.state === "frozen") {
    if (state.manifest_digest !== manifestDigest)
      throw new RestoreStateError("Frozen restore contents changed.");
    return { generationId, manifestDigest, objectCount: objects.length };
  }
  if (state.state !== "uploading")
    throw new RestoreStateError(
      "Restore generation cannot be frozen in its current state.",
    );

  const guardId = crypto.randomUUID();
  await guardedBatch(db, [
    db
      .prepare(
        "UPDATE generations SET state = 'frozen', manifest_digest = ?, transaction_marker = ? WHERE generation_id = ? AND state = 'uploading' AND staging_revision = ? AND EXISTS (SELECT 1 FROM vaults WHERE vault_id = generations.vault_id AND account_id = ?)",
      )
      .bind(
        manifestDigest,
        guardId,
        generationId,
        state.staging_revision,
        accountId,
      ),
    transactionGuard(
      db,
      guardId,
      "EXISTS (SELECT 1 FROM generations g JOIN vaults v ON v.vault_id = g.vault_id WHERE v.account_id = ? AND g.generation_id = ? AND g.state = 'frozen' AND g.manifest_digest = ? AND g.transaction_marker = ?)",
      [accountId, generationId, manifestDigest, guardId],
    ),
    clearTransactionGuard(db, guardId),
    db
      .prepare(
        "UPDATE generations SET transaction_marker = NULL WHERE generation_id = ? AND transaction_marker = ?",
      )
      .bind(generationId, guardId),
  ]);
  return { generationId, manifestDigest, objectCount: objects.length };
}

export async function commitRestoreGeneration(
  db: D1Database,
  accountId: AccountId,
  input: {
    requestId: string;
    generationId: GenerationId;
    expectedVaultRevision: number;
    expectedKeyRevision: number;
    manifestDigest?: string;
  },
  now = Date.now(),
): Promise<RestoreCommitResult> {
  const parsed = z
    .object({
      requestId: z.string().uuid(),
      generationId: generationIdSchema,
      expectedVaultRevision: z.number().int().nonnegative(),
      expectedKeyRevision: z.number().int().positive(),
      manifestDigest: z.string().optional(),
    })
    .strict()
    .parse(input);
  const state = await restoreState(db, accountId, parsed.generationId);
  if (!state?.manifest_digest)
    throw new RestoreStateError("Restore generation does not exist.");
  if (
    (parsed.manifestDigest !== undefined &&
      state.manifest_digest !== parsed.manifestDigest) ||
    state.expected_vault_revision !== parsed.expectedVaultRevision ||
    state.expected_key_revision !== parsed.expectedKeyRevision
  ) {
    throw new VaultConflictError();
  }

  const objectRows = await db
    .prepare(
      "SELECT object_id, kind, object_revision, nonce, ciphertext FROM vault_objects WHERE vault_id = ? AND generation_id = ? ORDER BY object_id",
    )
    .bind(state.vault_id, parsed.generationId)
    .all();
  const objectCount = objectRows.results.length;
  const canonicalRequest = JSON.stringify([
    accountId,
    parsed.requestId,
    parsed.generationId,
    parsed.expectedVaultRevision,
    parsed.expectedKeyRevision,
    state.manifest_digest,
  ]);
  const digest = await sha256Hex(encodeUtf8(canonicalRequest));
  const prior = await db
    .prepare(
      "SELECT request_digest, response_json FROM mutation_receipts WHERE account_id = ? AND request_id = ?",
    )
    .bind(accountId, parsed.requestId)
    .first();
  if (prior) {
    const receipt = z
      .object({ request_digest: z.string(), response_json: z.string() })
      .strict()
      .parse(prior);
    if (receipt.request_digest !== digest) throw new RequestIdReuseError();
    return restoreResultSchema.parse(JSON.parse(receipt.response_json));
  }
  if (state.state !== "frozen")
    throw new RestoreStateError("Only a frozen restore can be committed.");

  const result = restoreResultSchema.parse({
    requestId: parsed.requestId,
    generationId: parsed.generationId,
    vaultRevision: parsed.expectedVaultRevision + 1,
    objectCount,
    manifestDigest: state.manifest_digest,
  });
  const responseJson = JSON.stringify(result);
  const switchGuardId = crypto.randomUUID();
  const currentGuardId = crypto.randomUUID();
  const newCurrentGuardId = crypto.randomUUID();

  try {
    await guardedBatch(db, [
      db
        .prepare(
          "INSERT INTO mutation_receipts (account_id, request_id, request_digest, response_json, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(accountId, parsed.requestId, digest, responseJson, now),
      db
        .prepare(
          "UPDATE vaults SET active_generation_id = ?, vault_revision = vault_revision + 1, transaction_marker = ? WHERE account_id = ? AND vault_id = ? AND vault_revision = ? AND key_revision = ? AND EXISTS (SELECT 1 FROM generations WHERE vault_id = vaults.vault_id AND generation_id = ? AND state = 'frozen' AND manifest_digest = ?)",
        )
        .bind(
          parsed.generationId,
          parsed.requestId,
          accountId,
          state.vault_id,
          parsed.expectedVaultRevision,
          parsed.expectedKeyRevision,
          parsed.generationId,
          state.manifest_digest,
        ),
      transactionGuard(
        db,
        switchGuardId,
        "EXISTS (SELECT 1 FROM vaults WHERE account_id = ? AND vault_id = ? AND active_generation_id = ? AND vault_revision = ? AND key_revision = ? AND transaction_marker = ?)",
        [
          accountId,
          state.vault_id,
          parsed.generationId,
          parsed.expectedVaultRevision + 1,
          parsed.expectedKeyRevision,
          parsed.requestId,
        ],
      ),
      clearTransactionGuard(db, switchGuardId),
      db
        .prepare(
          "UPDATE generations SET state = 'retired', created_at = ?, transaction_marker = ? WHERE vault_id = ? AND state = 'current'",
        )
        .bind(now, currentGuardId, state.vault_id),
      transactionGuard(
        db,
        currentGuardId,
        "EXISTS (SELECT 1 FROM generations WHERE vault_id = ? AND state = 'retired' AND transaction_marker = ?)",
        [state.vault_id, currentGuardId],
      ),
      clearTransactionGuard(db, currentGuardId),
      db
        .prepare(
          "UPDATE generations SET state = 'current', transaction_marker = ? WHERE vault_id = ? AND generation_id = ? AND state = 'frozen' AND manifest_digest = ?",
        )
        .bind(
          newCurrentGuardId,
          state.vault_id,
          parsed.generationId,
          state.manifest_digest,
        ),
      transactionGuard(
        db,
        newCurrentGuardId,
        "EXISTS (SELECT 1 FROM generations WHERE vault_id = ? AND generation_id = ? AND state = 'current' AND manifest_digest = ? AND transaction_marker = ?)",
        [
          state.vault_id,
          parsed.generationId,
          state.manifest_digest,
          newCurrentGuardId,
        ],
      ),
      clearTransactionGuard(db, newCurrentGuardId),
      db
        .prepare(
          "UPDATE mutation_receipts SET response_json = ? WHERE account_id = ? AND request_id = ? AND request_digest = ?",
        )
        .bind(responseJson, accountId, parsed.requestId, digest),
      db
        .prepare(
          "UPDATE generations SET transaction_marker = NULL WHERE vault_id = ? AND transaction_marker IN (?, ?)",
        )
        .bind(state.vault_id, currentGuardId, newCurrentGuardId),
      db
        .prepare(
          "UPDATE vaults SET transaction_marker = NULL WHERE account_id = ? AND transaction_marker = ?",
        )
        .bind(accountId, parsed.requestId),
    ]);
    return result;
  } catch (error) {
    const raced = await db
      .prepare(
        "SELECT request_digest, response_json FROM mutation_receipts WHERE account_id = ? AND request_id = ?",
      )
      .bind(accountId, parsed.requestId)
      .first();
    if (raced) {
      const receipt = z
        .object({ request_digest: z.string(), response_json: z.string() })
        .strict()
        .parse(raced);
      if (receipt.request_digest !== digest) throw new RequestIdReuseError();
      return restoreResultSchema.parse(JSON.parse(receipt.response_json));
    }
    const current = await db
      .prepare(
        "SELECT vault_revision, key_revision FROM vaults WHERE account_id = ? AND vault_id = ?",
      )
      .bind(accountId, state.vault_id)
      .first();
    const vault = z
      .object({ vault_revision: z.number(), key_revision: z.number() })
      .strict()
      .safeParse(current);
    if (
      !vault.success ||
      vault.data.vault_revision !== parsed.expectedVaultRevision ||
      vault.data.key_revision !== parsed.expectedKeyRevision
    ) {
      throw new VaultConflictError();
    }
    throw error;
  }
}

export async function purgeExpiredRestores(db: D1Database, now = Date.now()) {
  await db
    .prepare(
      "DELETE FROM generations WHERE state IN ('uploading', 'frozen', 'aborted', 'retired') AND created_at <= ? AND NOT EXISTS (SELECT 1 FROM vaults WHERE vault_id = generations.vault_id AND active_generation_id = generations.generation_id)",
    )
    .bind(now - 24 * 60 * 60 * 1000)
    .run();
}
