import type {
  D1Database,
  D1PreparedStatement,
} from "@cloudflare/workers-types";
import {
  type BatchResult,
  batchResultSchema,
  type ObjectBatch,
  type ObjectBatchChange,
  VAULT_LIMITS,
  type VaultSnapshot,
} from "../../contracts/vault";
import type { AccountId } from "../../core/crypto/protocol";
import { RETENTION_MS } from "../../core/domain/vault";
import { assertVaultCapacity } from "./capacity";
import {
  clearTransactionGuard,
  guardedBatch,
  sha256Hex,
  transactionGuard,
} from "./guards";
import { RequestIdReuseError, VaultConflictError } from "./mutations";
import { readReceipt, type SavedReceipt } from "./receipts";
import { readVaultSnapshot } from "./snapshot";

function targetId(change: ObjectBatchChange) {
  return change.kind === "put" ? change.object.objectId : change.objectId;
}

function encodedChange(change: ObjectBatchChange) {
  return change.kind === "put"
    ? {
        kind: "put",
        expectedObjectRevision: change.expectedObjectRevision,
        object: {
          version: change.object.version,
          cipher: change.object.cipher,
          vaultId: change.object.vaultId,
          generationId: change.object.generationId,
          objectId: change.object.objectId,
          kind: change.object.kind,
          revision: change.object.revision,
          nonce: change.object.nonce,
          ciphertext: change.object.ciphertext,
        },
        deletedAt: change.deletedAt,
      }
    : {
        kind: "delete",
        objectId: change.objectId,
        objectKind: change.objectKind,
        expectedObjectRevision: change.expectedObjectRevision,
      };
}

function chunksFor(changes: ObjectBatchChange[]) {
  const chunks: string[] = [];
  let entries: string[] = [];
  let bytes = 2;
  for (const change of changes) {
    const entry = JSON.stringify(encodedChange(change));
    const size = new TextEncoder().encode(entry).length;
    if (size + 2 > VAULT_LIMITS.jsonChunkBytes)
      throw new TypeError("Mutation exceeds a JSON chunk.");
    if (bytes + size + (entries.length ? 1 : 0) > VAULT_LIMITS.jsonChunkBytes) {
      chunks.push(`[${entries.join(",")}]`);
      entries = [];
      bytes = 2;
    }
    bytes += size + (entries.length ? 1 : 0);
    entries.push(entry);
  }
  if (entries.length) chunks.push(`[${entries.join(",")}]`);
  return chunks;
}

function matches(
  snapshot: VaultSnapshot | null,
  command: ObjectBatch,
): snapshot is VaultSnapshot {
  if (
    !snapshot ||
    snapshot.vaultId !== command.vaultId ||
    snapshot.generationId !== command.generationId ||
    snapshot.vaultRevision !== command.expectedVaultRevision ||
    snapshot.keyRevision !== command.expectedKeyRevision
  )
    return false;
  const objects = new Map(
    snapshot.objects.map((object) => [object.objectId, object]),
  );
  return command.changes.every((change) => {
    const prior = objects.get(targetId(change));
    if (change.kind === "put")
      return change.expectedObjectRevision === null
        ? !prior
        : prior?.revision === change.expectedObjectRevision &&
            prior.kind === change.object.kind;
    return (
      prior?.revision === change.expectedObjectRevision &&
      prior.kind === change.objectKind
    );
  });
}

function savedResult(
  receipt: SavedReceipt,
  digest: string,
  command: ObjectBatch,
) {
  if (receipt.request_digest !== digest) throw new RequestIdReuseError();
  const result = batchResultSchema.parse(JSON.parse(receipt.response_json));
  if (
    result.requestId !== command.requestId ||
    result.generationId !== command.generationId ||
    result.vaultRevision !== command.expectedVaultRevision + 1 ||
    result.changedCount !== command.changes.length
  )
    throw new Error("Stored batch identity mismatch.");
  return result;
}

export async function commitObjectBatch(
  db: D1Database,
  accountId: AccountId,
  command: ObjectBatch,
): Promise<BatchResult> {
  const changes = [...command.changes].sort((a, b) =>
    targetId(a) < targetId(b) ? -1 : targetId(a) > targetId(b) ? 1 : 0,
  );
  const digest = await sha256Hex(
    new TextEncoder().encode(
      JSON.stringify([
        "object-batch-v1",
        accountId,
        command.requestId,
        command.vaultId,
        command.generationId,
        command.expectedVaultRevision,
        command.expectedKeyRevision,
        changes.map(encodedChange),
      ]),
    ),
  );
  const prior = await readReceipt(db, accountId, command.requestId);
  if (prior) return savedResult(prior, digest, command);
  const result: BatchResult = {
    kind: "batch-committed",
    requestId: command.requestId,
    generationId: command.generationId,
    vaultRevision: command.expectedVaultRevision + 1,
    changedCount: changes.length,
  };
  try {
    const snapshot = await readVaultSnapshot(db, accountId);
    if (!matches(snapshot, command)) throw new VaultConflictError();
    assertVaultCapacity(snapshot, changes);
    const chunks = chunksFor(changes);
    const vaultGuard = crypto.randomUUID();
    const statements: D1PreparedStatement[] = [
      db
        .prepare(
          "INSERT INTO mutation_receipts(account_id,request_id,request_digest,response_json,created_at) VALUES (?,?,?,?,?)",
        )
        .bind(
          accountId,
          command.requestId,
          digest,
          JSON.stringify(result),
          Date.now(),
        ),
      db
        .prepare(
          "UPDATE vaults SET vault_revision=vault_revision+1,transaction_marker=? WHERE account_id=? AND vault_id=? AND active_generation_id=? AND vault_revision=? AND key_revision=?",
        )
        .bind(
          command.requestId,
          accountId,
          command.vaultId,
          command.generationId,
          command.expectedVaultRevision,
          command.expectedKeyRevision,
        ),
      transactionGuard(
        db,
        vaultGuard,
        "EXISTS(SELECT 1 FROM vaults WHERE account_id=? AND vault_id=? AND active_generation_id=? AND vault_revision=? AND key_revision=? AND transaction_marker=?)",
        [
          accountId,
          command.vaultId,
          command.generationId,
          command.expectedVaultRevision + 1,
          command.expectedKeyRevision,
          command.requestId,
        ],
      ),
      clearTransactionGuard(db, vaultGuard),
    ];
    for (const chunk of chunks) {
      const guard = crypto.randomUUID();
      statements.push(
        transactionGuard(
          db,
          guard,
          `(SELECT COUNT(*) FROM json_each(?) j LEFT JOIN vault_objects o ON o.vault_id=? AND o.generation_id=? AND o.object_id=CASE WHEN json_extract(j.value,'$.kind')='put' THEN json_extract(j.value,'$.object.objectId') ELSE json_extract(j.value,'$.objectId') END WHERE (json_extract(j.value,'$.kind')='put' AND ((json_type(j.value,'$.expectedObjectRevision')='null' AND o.object_id IS NULL) OR (o.object_revision=json_extract(j.value,'$.expectedObjectRevision') AND o.kind=json_extract(j.value,'$.object.kind')))) OR (json_extract(j.value,'$.kind')='delete' AND o.object_revision=json_extract(j.value,'$.expectedObjectRevision') AND o.kind=json_extract(j.value,'$.objectKind'))) = json_array_length(?)`,
          [chunk, command.vaultId, command.generationId, chunk],
        ),
        clearTransactionGuard(db, guard),
      );
    }
    for (const chunk of chunks) {
      statements.push(
        db
          .prepare(
            `INSERT INTO vault_objects(vault_id,generation_id,object_id,kind,object_revision,nonce,ciphertext,transaction_marker,deleted_at,purge_at) SELECT json_extract(j.value,'$.object.vaultId'),json_extract(j.value,'$.object.generationId'),json_extract(j.value,'$.object.objectId'),json_extract(j.value,'$.object.kind'),json_extract(j.value,'$.object.revision'),json_extract(j.value,'$.object.nonce'),json_extract(j.value,'$.object.ciphertext'),?,json_extract(j.value,'$.deletedAt'),CASE WHEN json_extract(j.value,'$.deletedAt') IS NULL THEN NULL ELSE json_extract(j.value,'$.deletedAt')+? END FROM json_each(?) j WHERE json_extract(j.value,'$.kind')='put' ON CONFLICT(vault_id,generation_id,object_id) DO UPDATE SET kind=excluded.kind,object_revision=excluded.object_revision,nonce=excluded.nonce,ciphertext=excluded.ciphertext,transaction_marker=excluded.transaction_marker,deleted_at=excluded.deleted_at,purge_at=excluded.purge_at`,
          )
          .bind(command.requestId, RETENTION_MS, chunk),
        db
          .prepare(
            "DELETE FROM vault_objects WHERE vault_id=? AND generation_id=? AND object_id IN (SELECT json_extract(j.value,'$.objectId') FROM json_each(?) j WHERE json_extract(j.value,'$.kind')='delete')",
          )
          .bind(command.vaultId, command.generationId, chunk),
      );
    }
    statements.push(
      db
        .prepare(
          "UPDATE vault_objects SET transaction_marker=NULL WHERE vault_id=? AND generation_id=? AND transaction_marker=?",
        )
        .bind(command.vaultId, command.generationId, command.requestId),
      db
        .prepare(
          "UPDATE vaults SET transaction_marker=NULL WHERE account_id=? AND transaction_marker=?",
        )
        .bind(accountId, command.requestId),
    );
    await guardedBatch(db, statements);
    return result;
  } catch (error) {
    const raced = await readReceipt(db, accountId, command.requestId);
    if (raced) return savedResult(raced, digest, command);
    if (!matches(await readVaultSnapshot(db, accountId), command))
      throw new VaultConflictError();
    throw error;
  }
}
