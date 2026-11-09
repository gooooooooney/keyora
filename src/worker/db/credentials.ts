import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";

const consumedSchema = z.object({ credential_id: z.string().uuid() }).strict();
const failureSchema = z
  .object({ failed_attempts: z.number().int().nonnegative() })
  .strict();

export async function consumeOneTimeCredential(
  db: D1Database,
  credentialId: string,
  now = Date.now(),
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE one_time_credentials SET consumed_at = ? WHERE credential_id = ? AND consumed_at IS NULL AND expires_at > ? AND failed_attempts < 5 RETURNING credential_id",
    )
    .bind(now, credentialId, now)
    .first();
  return result === null
    ? false
    : consumedSchema.parse(result).credential_id === credentialId;
}

export async function recordCredentialFailure(
  db: D1Database,
  credentialId: string,
): Promise<number | null> {
  const result = await db
    .prepare(
      "UPDATE one_time_credentials SET failed_attempts = failed_attempts + 1 WHERE credential_id = ? AND consumed_at IS NULL AND failed_attempts < 5 RETURNING failed_attempts",
    )
    .bind(credentialId)
    .first();
  return result === null ? null : failureSchema.parse(result).failed_attempts;
}
