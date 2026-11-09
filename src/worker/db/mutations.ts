import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  type MutationResult,
  mutationResultSchema,
  type ObjectMutation,
  objectMutationSchema,
} from "../../contracts/vault";
import type { AccountId } from "../../core/crypto/protocol";
import {
  clearTransactionGuard,
  guardedBatch,
  sha256Hex,
  transactionGuard,
} from "./guards";

const receiptSchema = z
  .object({ request_digest: z.string().length(64), response_json: z.string() })
  .strict();

export class VaultConflictError extends Error {
  constructor() {
    super("Vault changed since this mutation was prepared.");
    this.name = "VaultConflictError";
  }
}

export class RequestIdReuseError extends Error {
  constructor() {
    super("Request ID was already used for a different mutation.");
    this.name = "RequestIdReuseError";
  }
}

function requestDigest(accountId: AccountId, command: ObjectMutation): string {
  return JSON.stringify([
    accountId,
    command.requestId,
    command.expectedVaultRevision,
    command.expectedKeyRevision,
    command.expectedObjectRevision,
    command.object.vaultId,
    command.object.generationId,
    command.object.objectId,
    command.object.kind,
    command.object.revision,
    command.object.nonce,
    command.object.ciphertext,
  ]);
}

async function readReceipt(
  db: D1Database,
  accountId: AccountId,
  requestId: string,
) {
  const row = await db
    .prepare(
      "SELECT request_digest, response_json FROM mutation_receipts WHERE account_id = ? AND request_id = ?",
    )
    .bind(accountId, requestId)
    .first();
  return row === null ? null : receiptSchema.parse(row);
}

function receiptResult(
  receipt: z.infer<typeof receiptSchema>,
  digest: string,
): MutationResult {
  if (receipt.request_digest !== digest) throw new RequestIdReuseError();
  return mutationResultSchema.parse(JSON.parse(receipt.response_json));
}

export async function commitObjectMutation(
  db: D1Database,
  accountId: AccountId,
  rawCommand: unknown,
  now = Date.now(),
): Promise<MutationResult> {
  const command = objectMutationSchema.parse(rawCommand);
  const digest = await sha256Hex(
    new TextEncoder().encode(requestDigest(accountId, command)),
  );
  const prior = await readReceipt(db, accountId, command.requestId);
  if (prior) return receiptResult(prior, digest);

  const result = mutationResultSchema.parse({
    requestId: command.requestId,
    generationId: command.object.generationId,
    vaultRevision: command.expectedVaultRevision + 1,
    objectRevision: command.object.revision,
  });
  const responseJson = JSON.stringify(result);
  const vaultGuardId = crypto.randomUUID();
  const objectGuardId = crypto.randomUUID();
  const objectWrite =
    command.expectedObjectRevision === null
      ? db
          .prepare(
            "INSERT INTO vault_objects (vault_id, generation_id, object_id, kind, object_revision, nonce, ciphertext, transaction_marker) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .bind(
            command.object.vaultId,
            command.object.generationId,
            command.object.objectId,
            command.object.kind,
            command.object.revision,
            command.object.nonce,
            command.object.ciphertext,
            command.requestId,
          )
      : db
          .prepare(
            "UPDATE vault_objects SET kind = ?, object_revision = ?, nonce = ?, ciphertext = ?, transaction_marker = ? WHERE vault_id = ? AND generation_id = ? AND object_id = ? AND object_revision = ?",
          )
          .bind(
            command.object.kind,
            command.object.revision,
            command.object.nonce,
            command.object.ciphertext,
            command.requestId,
            command.object.vaultId,
            command.object.generationId,
            command.object.objectId,
            command.expectedObjectRevision,
          );

  try {
    await guardedBatch(db, [
      db
        .prepare(
          "INSERT INTO mutation_receipts (account_id, request_id, request_digest, response_json, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(accountId, command.requestId, digest, responseJson, now),
      db
        .prepare(
          "UPDATE vaults SET vault_revision = vault_revision + 1, transaction_marker = ? WHERE account_id = ? AND vault_id = ? AND active_generation_id = ? AND vault_revision = ? AND key_revision = ?",
        )
        .bind(
          command.requestId,
          accountId,
          command.object.vaultId,
          command.object.generationId,
          command.expectedVaultRevision,
          command.expectedKeyRevision,
        ),
      transactionGuard(
        db,
        vaultGuardId,
        "EXISTS (SELECT 1 FROM vaults WHERE account_id = ? AND vault_id = ? AND active_generation_id = ? AND vault_revision = ? AND key_revision = ? AND transaction_marker = ?)",
        [
          accountId,
          command.object.vaultId,
          command.object.generationId,
          command.expectedVaultRevision + 1,
          command.expectedKeyRevision,
          command.requestId,
        ],
      ),
      clearTransactionGuard(db, vaultGuardId),
      objectWrite,
      transactionGuard(
        db,
        objectGuardId,
        "EXISTS (SELECT 1 FROM vault_objects WHERE vault_id = ? AND generation_id = ? AND object_id = ? AND object_revision = ? AND transaction_marker = ?)",
        [
          command.object.vaultId,
          command.object.generationId,
          command.object.objectId,
          command.object.revision,
          command.requestId,
        ],
      ),
      clearTransactionGuard(db, objectGuardId),
      db
        .prepare(
          "UPDATE mutation_receipts SET response_json = ? WHERE account_id = ? AND request_id = ? AND request_digest = ?",
        )
        .bind(responseJson, accountId, command.requestId, digest),
      db
        .prepare(
          "UPDATE vault_objects SET transaction_marker = NULL WHERE vault_id = ? AND generation_id = ? AND object_id = ? AND transaction_marker = ?",
        )
        .bind(
          command.object.vaultId,
          command.object.generationId,
          command.object.objectId,
          command.requestId,
        ),
      db
        .prepare(
          "UPDATE vaults SET transaction_marker = NULL WHERE account_id = ? AND transaction_marker = ?",
        )
        .bind(accountId, command.requestId),
    ]);
    return result;
  } catch (error) {
    const racedReceipt = await readReceipt(db, accountId, command.requestId);
    if (racedReceipt) return receiptResult(racedReceipt, digest);

    const state = await db
      .prepare(
        "SELECT v.vault_revision, v.key_revision, v.active_generation_id, o.object_revision FROM vaults v LEFT JOIN vault_objects o ON o.vault_id = v.vault_id AND o.generation_id = v.active_generation_id AND o.object_id = ? WHERE v.account_id = ? AND v.vault_id = ?",
      )
      .bind(command.object.objectId, accountId, command.object.vaultId)
      .first();
    if (!state) throw new VaultConflictError();
    const current = z
      .object({
        vault_revision: z.number(),
        key_revision: z.number(),
        active_generation_id: z.string(),
        object_revision: z.number().nullable(),
      })
      .strict()
      .parse(state);
    if (
      current.vault_revision !== command.expectedVaultRevision ||
      current.key_revision !== command.expectedKeyRevision ||
      current.active_generation_id !== command.object.generationId ||
      current.object_revision !== command.expectedObjectRevision
    ) {
      throw new VaultConflictError();
    }
    throw error;
  }
}
