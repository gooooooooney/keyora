import type { D1Database } from "@cloudflare/workers-types";
import {
  type RotateVaultKeys,
  vaultKeysRotatedSchema,
} from "../../contracts/vault";
import { encodeUtf8 } from "../../core/crypto/encoding";
import type { AccountId } from "../../core/crypto/protocol";
import {
  clearTransactionGuard,
  guardedBatch,
  sha256Hex,
  transactionGuard,
} from "./guards";
import { RequestIdReuseError, VaultConflictError } from "./mutations";
import { readReceipt } from "./receipts";

export async function rotateVaultKeys(
  db: D1Database,
  accountId: AccountId,
  sessionId: string,
  command: RotateVaultKeys,
  now = Date.now(),
) {
  const {
    requestId,
    vaultId,
    generationId,
    expectedKeyRevision,
    masterEnvelope,
    recoveryEnvelope,
  } = command;
  const digest = await sha256Hex(
    encodeUtf8(JSON.stringify(["vault-keys-rotated", command])),
  );
  const result = vaultKeysRotatedSchema.parse({
    kind: "vault-keys-rotated",
    requestId,
    vaultId,
    generationId,
    keyRevision: expectedKeyRevision + 1,
  });
  async function receipt() {
    const stored = await readReceipt(db, accountId, requestId);
    if (!stored) return null;
    if (stored.request_digest !== digest) throw new RequestIdReuseError();
    const saved = vaultKeysRotatedSchema.parse(
      JSON.parse(stored.response_json),
    );
    if (
      saved.requestId !== requestId ||
      saved.vaultId !== vaultId ||
      saved.generationId !== generationId ||
      saved.keyRevision !== result.keyRevision
    )
      throw new Error("Unexpected vault key receipt.");
    return saved;
  }
  const prior = await receipt();
  if (prior) return prior;
  const guard = crypto.randomUUID();
  try {
    await guardedBatch(db, [
      db
        .prepare(
          "INSERT INTO mutation_receipts (account_id, request_id, request_digest, response_json, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(accountId, requestId, digest, JSON.stringify(result), now),
      db
        .prepare(
          "UPDATE vaults SET key_revision = key_revision + 1, transaction_marker = ? WHERE account_id = ? AND vault_id = ? AND active_generation_id = ? AND key_revision = ? AND EXISTS (SELECT 1 FROM vault_key_envelopes WHERE vault_id = vaults.vault_id) AND EXISTS (SELECT 1 FROM auth_session WHERE id = ? AND userId = ? AND expiresAt > ?)",
        )
        .bind(
          guard,
          accountId,
          vaultId,
          generationId,
          expectedKeyRevision,
          sessionId,
          accountId,
          now,
        ),
      transactionGuard(
        db,
        guard,
        "EXISTS (SELECT 1 FROM vaults WHERE vault_id = ? AND account_id = ? AND key_revision = ? AND transaction_marker = ?)",
        [vaultId, accountId, result.keyRevision, guard],
      ),
      db
        .prepare(
          "UPDATE vault_key_envelopes SET master_envelope = ?, recovery_envelope = ? WHERE vault_id = ?",
        )
        .bind(
          JSON.stringify(masterEnvelope),
          JSON.stringify(recoveryEnvelope),
          vaultId,
        ),
      clearTransactionGuard(db, guard),
      db
        .prepare(
          "UPDATE vaults SET transaction_marker = NULL WHERE vault_id = ? AND transaction_marker = ?",
        )
        .bind(vaultId, guard),
    ]);
    return result;
  } catch (error) {
    const saved = await receipt();
    if (saved) return saved;
    const current = await db
      .prepare(
        "SELECT active_generation_id, key_revision FROM vaults WHERE account_id = ? AND vault_id = ?",
      )
      .bind(accountId, vaultId)
      .first<{ active_generation_id: string; key_revision: number }>();
    if (
      current?.active_generation_id !== generationId ||
      current.key_revision !== expectedKeyRevision
    )
      throw new VaultConflictError();
    throw error;
  }
}
