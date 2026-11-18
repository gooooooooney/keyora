import type { D1Database } from "@cloudflare/workers-types";
import type { z } from "zod";
import type { deleteAccountSchema } from "../../contracts/account-deletion";
import { type AccountId, accountIdSchema } from "../../core/crypto/protocol";

export async function requestAccountDeletion(
  db: D1Database,
  {
    accountId,
    email,
    sessionId,
    expectedVault,
  }: {
    accountId: AccountId;
    email: string;
    sessionId: string;
    expectedVault: z.infer<typeof deleteAccountSchema>["expectedVault"];
  },
  now = Date.now(),
) {
  const eligibility = expectedVault
    ? db
        .prepare(
          "INSERT INTO account_deletions(account_id, requested_at) SELECT userId, ? FROM auth_session WHERE userId = ? AND id = ? AND expiresAt > ? AND EXISTS (SELECT 1 FROM vaults WHERE account_id = ? AND vault_id = ? AND active_generation_id = ? AND key_revision = ?) ON CONFLICT DO NOTHING",
        )
        .bind(
          now,
          accountId,
          sessionId,
          now,
          accountId,
          expectedVault.vaultId,
          expectedVault.generationId,
          expectedVault.keyRevision,
        )
    : db
        .prepare(
          "INSERT INTO account_deletions(account_id, requested_at) SELECT userId, ? FROM auth_session WHERE userId = ? AND id = ? AND expiresAt > ? AND NOT EXISTS (SELECT 1 FROM vaults WHERE account_id = ?) ON CONFLICT DO NOTHING",
        )
        .bind(now, accountId, sessionId, now, accountId);
  const [claimed] = await db.batch([
    eligibility,
    db
      .prepare(
        "DELETE FROM auth_session WHERE userId = ? AND EXISTS (SELECT 1 FROM account_deletions WHERE account_id = ?)",
      )
      .bind(accountId, accountId),
    db
      .prepare(
        "DELETE FROM invites WHERE email = ? AND EXISTS (SELECT 1 FROM auth_user u JOIN account_deletions d ON d.account_id = u.id WHERE u.id = ? AND u.email = invites.email)",
      )
      .bind(email, accountId),
  ]);
  return claimed.meta.changes === 1;
}

export async function cleanDeletedAccount(
  db: D1Database,
  accountId: AccountId,
  now = Date.now(),
) {
  const pending =
    "EXISTS (SELECT 1 FROM account_deletions WHERE account_id = ? AND completed_at IS NULL)";
  await db.batch([
    db
      .prepare(
        `DELETE FROM generations WHERE vault_id = (SELECT vault_id FROM vaults WHERE account_id = ?) AND ${pending}`,
      )
      .bind(accountId, accountId),
    db
      .prepare(`DELETE FROM vaults WHERE account_id = ? AND ${pending}`)
      .bind(accountId, accountId),
    db
      .prepare(
        `DELETE FROM mutation_receipts WHERE account_id = ? AND ${pending}`,
      )
      .bind(accountId, accountId),
    db
      .prepare(
        `DELETE FROM one_time_credentials WHERE account_id = ? AND ${pending}`,
      )
      .bind(accountId, accountId),
    db
      .prepare(
        `DELETE FROM auth_verification WHERE identifier = (SELECT email FROM auth_user WHERE id = ?) AND ${pending}`,
      )
      .bind(accountId, accountId),
    db
      .prepare(
        `DELETE FROM auth_limits WHERE (key IN ('invite:' || ?, 'vault-keys:' || ?, 'delete-account:' || ?) OR key = (SELECT 'login:' || email FROM auth_user WHERE id = ?)) AND ${pending}`,
      )
      .bind(accountId, accountId, accountId, accountId, accountId),
    db
      .prepare(`DELETE FROM auth_user WHERE id = ? AND ${pending}`)
      .bind(accountId, accountId),
    db
      .prepare(
        "UPDATE account_deletions SET completed_at = ? WHERE account_id = ? AND completed_at IS NULL",
      )
      .bind(now, accountId),
  ]);
}

export async function cleanPendingAccountDeletions(db: D1Database) {
  const pending = await db
    .prepare(
      "SELECT account_id FROM account_deletions WHERE completed_at IS NULL ORDER BY requested_at LIMIT 20",
    )
    .all<{ account_id: string }>();
  const results = await Promise.allSettled(
    pending.results.map(({ account_id }) =>
      cleanDeletedAccount(db, accountIdSchema.parse(account_id)),
    ),
  );
  if (results.some((result) => result.status === "rejected"))
    throw new Error("Some account deletions still require cleanup.");
}
