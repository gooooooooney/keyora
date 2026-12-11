import { z } from "zod";
import { roleSchema } from "../../contracts/auth";
import { accountIdSchema } from "../../core/crypto/protocol";
import { invited } from "./invitations";
import type { createAuth } from "./service";

export async function readAccountIdentity(input: {
  auth: ReturnType<typeof createAuth>;
  db: D1Database;
  headers: Headers;
}) {
  const session = await input.auth.api.getSession({
    headers: input.headers,
    query: { disableCookieCache: true },
  });
  if (!session || !(await invited(input.db, session.user.email))) return null;
  const accountId = accountIdSchema.safeParse(session.user.id);
  const access = z
    .object({ role: roleSchema })
    .safeParse(
      await input.db
        .prepare(
          "SELECT role FROM auth_access WHERE userId=? AND NOT EXISTS (SELECT 1 FROM account_deletions WHERE account_id = auth_access.userId)",
        )
        .bind(session.user.id)
        .first(),
    );
  if (!accountId.success || !access.success) return null;
  return {
    accountId: accountId.data,
    sessionId: session.session.id,
    email: session.user.email,
    role: access.data.role,
    emailVerified: Boolean(session.user.emailVerified),
  };
}
