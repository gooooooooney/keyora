import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  type AccountId,
  cipherName,
  cryptoVersion,
  type EncryptedObject,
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

export interface VaultSnapshot {
  vaultId: string;
  generationId: string;
  vaultRevision: number;
  keyRevision: number;
  objects: EncryptedObject[];
}

export async function readVaultSnapshot(
  db: D1Database,
  accountId: AccountId,
): Promise<VaultSnapshot | null> {
  const query = await db
    .prepare(
      "SELECT v.vault_id AS vaultId, v.active_generation_id AS generationId, v.vault_revision AS vaultRevision, v.key_revision AS keyRevision, o.object_id AS objectId, o.kind, o.object_revision AS objectRevision, o.nonce, o.ciphertext FROM vaults v LEFT JOIN vault_objects o ON o.vault_id = v.vault_id AND o.generation_id = v.active_generation_id WHERE v.account_id = ? ORDER BY o.object_id",
    )
    .bind(accountId)
    .all();
  if (query.results.length === 0) return null;

  const rows = query.results.map((value) => rowSchema.parse(value));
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
