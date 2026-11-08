import type {
  D1Database,
  D1PreparedStatement,
} from "@cloudflare/workers-types";

export function transactionGuard(
  db: D1Database,
  guardId: string,
  predicate: string,
  bindings: Array<string | number>,
) {
  return db
    .prepare(
      `INSERT INTO transaction_guards (guard_id, passed) SELECT ?, (${predicate})`,
    )
    .bind(guardId, ...bindings);
}

export function clearTransactionGuard(db: D1Database, guardId: string) {
  return db
    .prepare("DELETE FROM transaction_guards WHERE guard_id = ?")
    .bind(guardId);
}

export async function guardedBatch(
  db: D1Database,
  statements: D1PreparedStatement[],
): Promise<void> {
  const results = await db.batch(statements);
  if (results.some((result) => !result.success))
    throw new Error("D1 returned an unsuccessful batch statement.");
}

export async function sha256Hex(value: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", value.slice().buffer);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
