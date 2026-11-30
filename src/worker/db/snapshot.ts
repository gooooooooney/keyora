import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  type AccountVault,
  accountVaultSchema,
  trashMetadataSchema,
  type VaultSnapshot,
} from "../../contracts/vault";
import {
  type AccountId,
  cipherName,
  cryptoVersion,
  encryptedObjectSchema,
  generationIdSchema,
  vaultIdSchema,
} from "../../core/crypto/protocol";

const rowSchema = z
  .object({
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    vaultRevision: z.number().int().nonnegative(),
    keyRevision: z.number().int().positive(),
    objectId: z.string().nullable(),
    kind: z.enum(["record", "folder"]).nullable(),
    objectRevision: z.number().int().positive().nullable(),
    nonce: z.string().nullable(),
    ciphertext: z.string().nullable(),
  })
  .strict();

const ACCOUNT_VAULT_OBJECT_ORDER =
  "CASE WHEN o.kind = 'record' THEN 0 ELSE 1 END, CASE WHEN o.kind = 'record' THEN o.rowid END DESC, o.rowid ASC, o.object_id ASC";

function snapshotStatement(
  db: D1Database,
  accountId: AccountId,
  orderBy = "o.object_id",
) {
  return db
    .prepare(
      `SELECT v.vault_id AS vaultId, v.active_generation_id AS generationId, v.vault_revision AS vaultRevision, v.key_revision AS keyRevision, o.object_id AS objectId, o.kind, o.object_revision AS objectRevision, o.nonce, o.ciphertext FROM vaults v LEFT JOIN vault_objects o ON o.vault_id = v.vault_id AND o.generation_id = v.active_generation_id WHERE v.account_id = ? ORDER BY ${orderBy}`,
    )
    .bind(accountId);
}

function decodeSnapshot(values: unknown[]): VaultSnapshot | null {
  if (values.length === 0) return null;

  const rows = values.map((value) => rowSchema.parse(value));
  const first = rows[0];
  if (!first) return null;
  const objects = rows.flatMap((row) => {
    if (row.objectId === null) return [];
    return [
      encryptedObjectSchema.parse({
        version: cryptoVersion,
        cipher: cipherName,
        vaultId: row.vaultId,
        generationId: row.generationId,
        objectId: row.objectId,
        kind: row.kind,
        revision: row.objectRevision,
        nonce: row.nonce,
        ciphertext: row.ciphertext,
      }),
    ];
  });
  return {
    vaultId: first.vaultId,
    generationId: first.generationId,
    vaultRevision: first.vaultRevision,
    keyRevision: first.keyRevision,
    objects,
  };
}

export async function readVaultSnapshot(
  db: D1Database,
  accountId: AccountId,
): Promise<VaultSnapshot | null> {
  return decodeSnapshot((await snapshotStatement(db, accountId).all()).results);
}

export async function readAccountVault(
  db: D1Database,
  accountId: AccountId,
): Promise<AccountVault | null> {
  const [snapshotResult, envelopeResult, trashResult] = await db.batch([
    snapshotStatement(db, accountId, ACCOUNT_VAULT_OBJECT_ORDER),
    db
      .prepare(
        "SELECT e.master_envelope AS masterEnvelope,e.recovery_envelope AS recoveryEnvelope FROM vaults v LEFT JOIN vault_key_envelopes e ON e.vault_id=v.vault_id WHERE v.account_id=?",
      )
      .bind(accountId),
    db
      .prepare(
        "SELECT o.object_id AS objectId,o.deleted_at AS deletedAt,o.purge_at AS purgeAt FROM vaults v JOIN vault_objects o ON o.vault_id=v.vault_id AND o.generation_id=v.active_generation_id WHERE v.account_id=? AND (o.deleted_at IS NOT NULL OR o.purge_at IS NOT NULL) ORDER BY o.object_id",
      )
      .bind(accountId),
  ]);
  const snapshot = decodeSnapshot(snapshotResult.results);
  if (!snapshot) return null;
  const envelopes = z
    .object({ masterEnvelope: z.string(), recoveryEnvelope: z.string() })
    .strict()
    .parse(envelopeResult.results[0]);
  return accountVaultSchema.parse({
    ...snapshot,
    masterEnvelope: JSON.parse(envelopes.masterEnvelope),
    recoveryEnvelope: JSON.parse(envelopes.recoveryEnvelope),
    trash: trashResult.results.map((row) => trashMetadataSchema.parse(row)),
  });
}
