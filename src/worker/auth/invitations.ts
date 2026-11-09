export async function invited(db: D1Database, email: string) {
  return Boolean(
    await db
      .prepare("SELECT email FROM invites WHERE email = ? AND active = 1")
      .bind(email)
      .first(),
  );
}
