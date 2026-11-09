import { hashPassword } from "better-auth/crypto";
import { emailSchema } from "../../contracts/auth.ts";

type Authority =
  | { kind: "bootstrap" }
  | { kind: "session"; userId: string; sessionId: string };
export async function accountStatements(input: {
  email: string;
  password: string;
  authority: Authority;
}) {
  const email = emailSchema.parse(input.email);
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(input.password);
  const now = Date.now();
  const authority = input.authority;
  const gate =
    authority.kind === "bootstrap"
      ? "NOT EXISTS(SELECT 1 FROM auth_access WHERE role='superadmin')"
      : "EXISTS(SELECT 1 FROM auth_access a JOIN auth_session s ON s.userId=a.userId JOIN auth_user u ON u.id=a.userId JOIN invites i ON i.email=u.email WHERE a.userId=? AND a.role='superadmin' AND s.id=? AND s.expiresAt>? AND i.active=1)";
  const role = authority.kind === "bootstrap" ? "superadmin" : "member";
  return [
    {
      sql: `INSERT INTO auth_user(id,name,email,emailVerified,createdAt,updatedAt) SELECT ?,?,?,0,?,? WHERE ${gate}`,
      params: [
        userId,
        email,
        email,
        now,
        now,
        ...(authority.kind === "session"
          ? [authority.userId, authority.sessionId, now]
          : []),
      ],
    },
    {
      sql: "INSERT INTO auth_account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES (?,?,'credential',?,?,?,?)",
      params: [crypto.randomUUID(), userId, userId, passwordHash, now, now],
    },
    {
      sql: "INSERT INTO invites(email,active) VALUES (?,1) ON CONFLICT(email) DO UPDATE SET active=1",
      params: [email],
    },
    {
      sql: "INSERT INTO auth_access(userId,role) VALUES (?,?)",
      params: [userId, role],
    },
  ];
}
export async function provisionAccount(
  db: D1Database,
  input: Parameters<typeof accountStatements>[0],
) {
  const statements = await accountStatements(input);
  await db.batch(
    statements.map((statement) =>
      db.prepare(statement.sql).bind(...statement.params),
    ),
  );
}
export function generateInitialPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
