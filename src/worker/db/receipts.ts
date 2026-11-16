import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import type { AccountId } from "../../core/crypto/protocol";

const receiptSchema = z
  .object({
    request_digest: z.string().regex(/^[a-f0-9]{64}$/),
    response_json: z.string(),
  })
  .strict();
export type SavedReceipt = z.infer<typeof receiptSchema>;

export async function readReceipt(
  db: D1Database,
  accountId: AccountId,
  requestId: string,
): Promise<SavedReceipt | null> {
  const row = await db
    .prepare(
      "SELECT request_digest, response_json FROM mutation_receipts WHERE account_id=? AND request_id=?",
    )
    .bind(accountId, requestId)
    .first();
  return row === null ? null : receiptSchema.parse(row);
}
