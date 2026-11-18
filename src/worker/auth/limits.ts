export async function permit(
  db: D1Database,
  key: string,
  max: number,
  seconds: number,
) {
  const now = Date.now();
  await db.prepare("DELETE FROM auth_limits WHERE resetAt<=?").bind(now).run();
  return Boolean(
    await db
      .prepare(
        `INSERT INTO auth_limits(key,count,resetAt) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN resetAt<=? THEN 1 ELSE count+1 END,resetAt=CASE WHEN resetAt<=? THEN excluded.resetAt ELSE resetAt END WHERE resetAt<=? OR count<? RETURNING count`,
      )
      .bind(key, now + seconds * 1000, now, now, now, max)
      .first(),
  );
}
