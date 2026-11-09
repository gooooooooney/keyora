import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  type CommittedRequest,
  type CreateVault,
  committedRequestSchema,
  type VaultCreated,
  vaultCreatedSchema,
} from "../../contracts/vault";
import { decodeUtf8 } from "../../core/crypto/encoding";
import { type AccountId, keyEnvelopeAad } from "../../core/crypto/protocol";
import { guardedBatch, sha256Hex } from "./guards";
import { RequestIdReuseError, VaultConflictError } from "./mutations";

const receiptSchema = z
  .object({
    request_digest: z.string().regex(/^[a-f0-9]{64}$/),
    response_json: z.string(),
  })
  .strict();

async function readReceipt(
  db: D1Database,
  accountId: AccountId,
  requestId: string,
) {
  const row = await db
    .prepare(
      "SELECT request_digest, response_json FROM mutation_receipts WHERE account_id=? AND request_id=?",
    )
    .bind(accountId, requestId)
    .first();
  return row === null ? null : receiptSchema.parse(row);
}

export async function readCommittedRequest(
  db: D1Database,
  accountId: AccountId,
  requestId: string,
): Promise<CommittedRequest | null> {
  const receipt = await readReceipt(db, accountId, requestId);
  if (!receipt) return null;
  const result = committedRequestSchema.parse(
    JSON.parse(receipt.response_json),
  );
  if (result.requestId !== requestId)
    throw new Error("Stored request identity mismatch.");
  return result;
}

function savedCreation(
  receipt: z.infer<typeof receiptSchema>,
  digest: string,
  command: CreateVault,
) {
  if (receipt.request_digest !== digest) throw new RequestIdReuseError();
  const result = vaultCreatedSchema.parse(JSON.parse(receipt.response_json));
  if (
    result.requestId !== command.requestId ||
    result.vaultId !== command.vaultId ||
    result.generationId !== command.generationId
  )
    throw new Error("Stored creation identity mismatch.");
  return result;
}

export async function createAccountVault(
  db: D1Database,
  accountId: AccountId,
  command: CreateVault,
): Promise<VaultCreated> {
  const digest = await sha256Hex(
    new TextEncoder().encode(
      JSON.stringify([
        "vault-create-v1",
        accountId,
        command.requestId,
        command.vaultId,
        command.generationId,
        decodeUtf8(keyEnvelopeAad(command.masterEnvelope)),
        command.masterEnvelope.nonce,
        command.masterEnvelope.ciphertext,
        decodeUtf8(keyEnvelopeAad(command.recoveryEnvelope)),
        command.recoveryEnvelope.nonce,
        command.recoveryEnvelope.ciphertext,
      ]),
    ),
  );
  const prior = await readReceipt(db, accountId, command.requestId);
  if (prior) return savedCreation(prior, digest, command);
  const result: VaultCreated = {
    kind: "vault-created",
    requestId: command.requestId,
    vaultId: command.vaultId,
    generationId: command.generationId,
    vaultRevision: 0,
    keyRevision: 1,
  };
  const now = Date.now();
  try {
    await guardedBatch(db, [
      db
        .prepare(
          "INSERT INTO mutation_receipts(account_id,request_id,request_digest,response_json,created_at) VALUES (?,?,?,?,?)",
        )
        .bind(
          accountId,
          command.requestId,
          digest,
          JSON.stringify(result),
          now,
        ),
      db
        .prepare(
          "INSERT INTO generations(vault_id,generation_id,state,created_at) VALUES (?,?,'current',?)",
        )
        .bind(command.vaultId, command.generationId, now),
      db
        .prepare(
          "INSERT INTO vaults(account_id,vault_id,active_generation_id,vault_revision,key_revision) VALUES (?,?,?,0,1)",
        )
        .bind(accountId, command.vaultId, command.generationId),
      db
        .prepare(
          "INSERT INTO vault_key_envelopes(vault_id,master_envelope,recovery_envelope) VALUES (?,?,?)",
        )
        .bind(
          command.vaultId,
          JSON.stringify(command.masterEnvelope),
          JSON.stringify(command.recoveryEnvelope),
        ),
    ]);
    return result;
  } catch (error) {
    const raced = await readReceipt(db, accountId, command.requestId);
    if (raced) return savedCreation(raced, digest, command);
    const collision = await db
      .prepare(
        "SELECT 1 FROM vaults WHERE account_id=? OR vault_id=? UNION ALL SELECT 1 FROM generations WHERE vault_id=? LIMIT 1",
      )
      .bind(accountId, command.vaultId, command.vaultId)
      .first();
    if (collision) throw new VaultConflictError();
    throw error;
  }
}
