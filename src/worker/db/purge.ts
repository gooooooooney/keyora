import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  accountIdSchema,
  generationIdSchema,
  vaultIdSchema,
} from "../../core/crypto/protocol";

const dueVaultSchema = z
  .object({
    accountId: accountIdSchema,
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    vaultRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER - 1),
    keyRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

export async function purgeExpiredTrash(db: D1Database, now = Date.now()) {
  const due = await db
    .prepare(
      "SELECT DISTINCT v.account_id AS accountId,v.vault_id AS vaultId,v.active_generation_id AS generationId,v.vault_revision AS vaultRevision,v.key_revision AS keyRevision FROM vaults v JOIN vault_objects o ON o.vault_id=v.vault_id AND o.generation_id=v.active_generation_id WHERE o.kind='record' AND o.purge_at<=?",
    )
    .bind(now)
    .all();
  let removed = 0;
  for (const value of due.results) {
    const vault = dueVaultSchema.parse(value);
    const marker = crypto.randomUUID();
    const results = await db.batch([
      db
        .prepare(
          "UPDATE vaults SET vault_revision=vault_revision+1,transaction_marker=? WHERE account_id=? AND vault_id=? AND active_generation_id=? AND vault_revision=? AND key_revision=? AND EXISTS(SELECT 1 FROM vault_objects WHERE vault_id=? AND generation_id=? AND kind='record' AND purge_at<=?)",
        )
        .bind(
          marker,
          vault.accountId,
          vault.vaultId,
          vault.generationId,
          vault.vaultRevision,
          vault.keyRevision,
          vault.vaultId,
          vault.generationId,
          now,
        ),
      db
        .prepare(
          "DELETE FROM vault_objects WHERE vault_id=? AND generation_id=? AND kind='record' AND purge_at<=? AND EXISTS(SELECT 1 FROM vaults WHERE account_id=? AND vault_id=? AND active_generation_id=? AND transaction_marker=?)",
        )
        .bind(
          vault.vaultId,
          vault.generationId,
          now,
          vault.accountId,
          vault.vaultId,
          vault.generationId,
          marker,
        ),
      db
        .prepare(
          "UPDATE vaults SET transaction_marker=NULL WHERE account_id=? AND transaction_marker=?",
        )
        .bind(vault.accountId, marker),
    ]);
    if (results.some((result) => !result.success))
      throw new Error("Trash purge did not commit.");
    removed += results[1].meta.changes;
  }
  return { removed };
}
