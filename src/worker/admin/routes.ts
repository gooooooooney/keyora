import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { AdminLogEntry } from "../../contracts/admin";
import {
  type AdminLogLevel,
  adminClearRateLimitSchema,
  adminLogQuerySchema,
  adminPurgeLogsSchema,
  adminToggleUserActiveSchema,
  logCategorySchema,
  logLevelSchema,
} from "../../contracts/admin";
import { isAllowedMutationRequest } from "../auth/request-guard";
import type { AuthEnvironment } from "../auth/service";
import { readAccountIdentity } from "../auth/session";
import { cleanPendingAccountDeletions } from "../db/account-deletion";
import { purgeExpiredTrash } from "../db/purge";
import { purgeExpiredRestores } from "../db/restore";
import { backgroundContext } from "../email/service";
import { purgeAdminLogs, scheduleAdminLog } from "./logger";

type AdminIdentity = NonNullable<
  Awaited<ReturnType<typeof readAccountIdentity>>
> & { role: "superadmin" };

export const adminRoutes = new Hono<{
  Bindings: AuthEnvironment;
  Variables: { adminIdentity: AdminIdentity };
}>();

adminRoutes.use(
  "*",
  bodyLimit({
    maxSize: 2048,
    onError: (c) =>
      c.json({ error: { code: "ADMIN_413", message: "请求内容过大" } }, 413),
  }),
);

/** 管理员守卫：绑定与来源校验 → 变更请求同源校验 → 身份与 superadmin 角色。 */
adminRoutes.use("*", async (c, next) => {
  const fail = (status: 400 | 401 | 403 | 404 | 503, message: string) =>
    c.json({ error: { code: `ADMIN_${status}`, message } }, status);
  if (
    !c.env.KEYORA_DB ||
    !c.env.AUTH_SECRET ||
    c.env.AUTH_SECRET.length < 32 ||
    !c.env.AUTH_ORIGIN
  )
    return fail(503, "管理服务暂不可用，请稍后重试");
  if (new URL(c.req.url).origin !== c.env.AUTH_ORIGIN)
    return fail(403, "没有执行该操作的权限");
  if (
    c.req.method !== "GET" &&
    !isAllowedMutationRequest({
      headers: c.req.raw.headers,
      authOrigin: c.env.AUTH_ORIGIN,
      allowMobileSignIn: false,
    })
  )
    return fail(403, "没有执行该操作的权限");
  const { createAuth } = await import("../auth/service");
  const identity = await readAccountIdentity({
    auth: createAuth(c.env),
    db: c.env.KEYORA_DB,
    headers: c.req.raw.headers,
  });
  if (!identity) return fail(401, "登录状态已失效，请重新登录");
  if (identity.role !== "superadmin") return fail(403, "没有执行该操作的权限");
  c.set("adminIdentity", identity as AdminIdentity);
  await next();
});

adminRoutes.onError((error, c) => {
  const identity = c.get("adminIdentity") as AdminIdentity | undefined;
  scheduleAdminLog(backgroundContext(c), c.env.KEYORA_DB, {
    category: "error",
    level: "error",
    event: "admin_unhandled_error",
    message: error instanceof Error ? error.message : "管理接口异常",
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    actorUserId: identity?.accountId ?? null,
    actorEmail: identity?.email ?? null,
    ip: c.req.header("cf-connecting-ip") ?? "local",
    userAgent: c.req.header("user-agent") ?? null,
    detail: error,
  });
  return c.json(
    { error: { code: "ADMIN_500", message: "请求失败，请稍后重试" } },
    500,
  );
});

async function readJsonBody(context: {
  req: { json(): Promise<unknown> };
}): Promise<unknown> {
  try {
    return await context.req.json();
  } catch {
    return undefined;
  }
}

/** 单值查询，查询失败（如表尚未建立）时返回 null，由调用方兜底为 0。 */
async function firstSafe<T>(
  db: D1Database,
  sql: string,
  ...params: (string | number)[]
): Promise<T | null> {
  try {
    return await db
      .prepare(sql)
      .bind(...params)
      .first<T>();
  } catch {
    return null;
  }
}

function numberOr(row: unknown, key: string): number {
  const value = (row as Record<string, unknown> | null)?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

const adminLogRowSchema = z.object({
  id: z.string(),
  created_at: z.number(),
  level: logLevelSchema,
  category: logCategorySchema,
  event: z.string(),
  message: z.string(),
  method: z.string().nullable(),
  path: z.string().nullable(),
  status: z.number().nullable(),
  duration_ms: z.number().nullable(),
  actor_user_id: z.string().nullable(),
  actor_email: z.string().nullable(),
  target_email: z.string().nullable(),
  ip: z.string().nullable(),
  user_agent: z.string().nullable(),
  detail_json: z.string().nullable(),
});

function toLogEntry(row: z.infer<typeof adminLogRowSchema>): AdminLogEntry {
  let detail: unknown = null;
  if (row.detail_json) {
    try {
      detail = JSON.parse(row.detail_json) as unknown;
    } catch {
      detail = null;
    }
  }
  return {
    id: row.id,
    createdAt: row.created_at,
    level: row.level,
    category: row.category,
    event: row.event,
    message: row.message,
    method: row.method ?? null,
    path: row.path ?? null,
    status: row.status ?? null,
    durationMs: row.duration_ms ?? null,
    actorUserId: row.actor_user_id ?? null,
    actorEmail: row.actor_email ?? null,
    targetEmail: row.target_email ?? null,
    ip: row.ip ?? null,
    userAgent: row.user_agent ?? null,
    detail,
  };
}

function escapeLike(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
}

// ---------------------------------------------------------------------------
// 概览：全局聚合统计（零知识：密码库仅统计数量与密文字节数）。
// ---------------------------------------------------------------------------
adminRoutes.get("/api/v1/admin/overview", async (c) => {
  const db = c.env.KEYORA_DB;
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const totalUsers =
    (await firstSafe<{ n: number }>(db, "SELECT COUNT(*) AS n FROM auth_user"))
      ?.n ?? 0;
  const invitedActive =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM auth_user u JOIN invites i ON i.email=u.email LEFT JOIN account_deletions d ON d.account_id=u.id AND d.completed_at IS NULL WHERE i.active=1 AND d.account_id IS NULL",
      )
    )?.n ?? 0;
  const pendingDeletion =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM account_deletions WHERE completed_at IS NULL",
      )
    )?.n ?? 0;
  const superadmins =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM auth_access WHERE role='superadmin'",
      )
    )?.n ?? 0;
  const activeSessions =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM auth_session WHERE expiresAt>?",
        now,
      )
    )?.n ?? 0;
  const vaultRow = await firstSafe<{ objects: number; bytes: number }>(
    db,
    "SELECT COUNT(*) AS objects, COALESCE(SUM(LENGTH(o.ciphertext)),0) AS bytes FROM vault_objects o JOIN vaults v ON v.vault_id=o.vault_id AND o.generation_id=v.active_generation_id WHERE o.deleted_at IS NULL",
  );
  const withVault =
    (await firstSafe<{ n: number }>(db, "SELECT COUNT(*) AS n FROM vaults"))
      ?.n ?? 0;
  const logsTotal =
    (await firstSafe<{ n: number }>(db, "SELECT COUNT(*) AS n FROM admin_logs"))
      ?.n ?? 0;
  const last24hRequests =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM admin_logs WHERE category='http' AND created_at>=?",
        dayAgo,
      )
    )?.n ?? 0;
  const last24hErrors =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM admin_logs WHERE level='error' AND created_at>=?",
        dayAgo,
      )
    )?.n ?? 0;
  const last24hWarnings =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM admin_logs WHERE level='warn' AND created_at>=?",
        dayAgo,
      )
    )?.n ?? 0;
  const lastCron = await firstSafe<{
    created_at: number;
    level: AdminLogLevel;
  }>(
    db,
    "SELECT created_at, level FROM admin_logs WHERE category='cron' ORDER BY created_at DESC LIMIT 1",
  );
  const activeRateLimits =
    (
      await firstSafe<{ n: number }>(
        db,
        "SELECT COUNT(*) AS n FROM auth_limits WHERE resetAt>?",
        now,
      )
    )?.n ?? 0;
  return c.json({
    users: {
      total: totalUsers,
      active: invitedActive,
      disabled: Math.max(0, totalUsers - invitedActive - pendingDeletion),
      pendingDeletion,
      withVault,
      superadmins,
    },
    sessions: { active: activeSessions },
    vault: {
      totalObjects: numberOr(vaultRow, "objects"),
      totalCiphertextBytes: numberOr(vaultRow, "bytes"),
    },
    logs: {
      total: logsTotal,
      last24hRequests,
      last24hErrors,
      last24hWarnings,
      lastCronAt: lastCron?.created_at ?? null,
      lastCronStatus: lastCron?.level ?? null,
    },
    rateLimits: { activeCount: activeRateLimits },
  });
});

// ---------------------------------------------------------------------------
// 日志查询：级别/分类/关键词/时间过滤 + 分页，按时间倒序。
// ---------------------------------------------------------------------------
adminRoutes.get("/api/v1/admin/logs", async (c) => {
  const url = new URL(c.req.url);
  const parsed = adminLogQuerySchema.safeParse({
    level: url.searchParams.get("level") ?? undefined,
    category: url.searchParams.get("category") ?? undefined,
    search: url.searchParams.get("search") ?? undefined,
    since: url.searchParams.get("since") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
  });
  if (!parsed.success)
    return c.json(
      { error: { code: "ADMIN_400", message: "日志查询参数无效" } },
      400,
    );
  const query = parsed.data;
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (query.level) {
    conditions.push("level = ?");
    params.push(query.level);
  }
  if (query.category) {
    conditions.push("category = ?");
    params.push(query.category);
  }
  if (query.since !== undefined) {
    conditions.push("created_at >= ?");
    params.push(query.since);
  }
  if (query.search) {
    const like = `%${escapeLike(query.search)}%`;
    conditions.push(
      "(event LIKE ? ESCAPE '\\' OR message LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\' OR actor_email LIKE ? ESCAPE '\\' OR target_email LIKE ? ESCAPE '\\')",
    );
    params.push(like, like, like, like, like);
  }
  const whereSql = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const total =
    (
      await firstSafe<{ n: number }>(
        c.env.KEYORA_DB,
        `SELECT COUNT(*) AS n FROM admin_logs ${whereSql}`,
        ...params,
      )
    )?.n ?? 0;
  let items: AdminLogEntry[] = [];
  try {
    const rows = await c.env.KEYORA_DB.prepare(
      `SELECT * FROM admin_logs ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
      .bind(...params, query.limit, query.offset)
      .all();
    for (const row of rows.results) {
      const parsed = adminLogRowSchema.safeParse(row);
      if (parsed.success) items.push(toLogEntry(parsed.data));
    }
  } catch {
    items = [];
  }
  return c.json({
    items,
    total,
    limit: query.limit,
    offset: query.offset,
  });
});

// ---------------------------------------------------------------------------
// 日志清理：expired（保留期 + 行数上限）或 all（全部清空）。
// ---------------------------------------------------------------------------
adminRoutes.post("/api/v1/admin/logs/purge", async (c) => {
  const identity = c.get("adminIdentity");
  const parsed = adminPurgeLogsSchema.safeParse(await readJsonBody(c));
  if (!parsed.success)
    return c.json(
      { error: { code: "ADMIN_400", message: "清理参数无效" } },
      400,
    );
  const result = await purgeAdminLogs(c.env.KEYORA_DB, {
    ...(parsed.data.mode === "all" ? { purgeAll: true } : {}),
  });
  scheduleAdminLog(backgroundContext(c), c.env.KEYORA_DB, {
    category: "admin",
    level: "info",
    event: "logs_purged",
    message:
      parsed.data.mode === "all"
        ? "管理员清空了全部管理日志"
        : "管理员清理了过期管理日志",
    actorUserId: identity.accountId,
    actorEmail: identity.email,
    ip: c.req.header("cf-connecting-ip") ?? "local",
    userAgent: c.req.header("user-agent") ?? null,
    detail: { mode: parsed.data.mode, ...result },
  });
  return c.json(result);
});

// ---------------------------------------------------------------------------
// 用户列表：认证元数据 + 活跃会话 + 密码库元数据（仅数量与密文字节）。
// 严禁查询 auth_account.password、session token 或任何密文内容。
// ---------------------------------------------------------------------------
adminRoutes.get("/api/v1/admin/users", async (c) => {
  const db = c.env.KEYORA_DB;
  const now = Date.now();
  const rows = await db
    .prepare(
      `SELECT u.id AS id, u.email AS email, u.emailVerified AS emailVerified,
        u.createdAt AS createdAt, u.updatedAt AS updatedAt, a.role AS role,
        i.active AS inviteActive,
        (SELECT COUNT(*) FROM auth_session s WHERE s.userId=u.id AND s.expiresAt>?) AS activeSessions,
        (SELECT MAX(s2.createdAt) FROM auth_session s2 WHERE s2.userId=u.id) AS lastSessionAt,
        d.requested_at AS pendingDeletionAt
      FROM auth_user u
      JOIN auth_access a ON a.userId=u.id
      LEFT JOIN invites i ON i.email=u.email
      LEFT JOIN account_deletions d ON d.account_id=u.id AND d.completed_at IS NULL
      ORDER BY u.createdAt ASC, u.email ASC`,
    )
    .bind(now)
    .all<{
      id: string;
      email: string;
      emailVerified: number;
      createdAt: number;
      updatedAt: number;
      role: "superadmin" | "member";
      inviteActive: number | null;
      activeSessions: number;
      lastSessionAt: number | null;
      pendingDeletionAt: number | null;
    }>();
  const vaultAccountIds = new Set<string>();
  try {
    const accounts = await db
      .prepare("SELECT account_id FROM vaults")
      .all<{ account_id: string }>();
    for (const row of accounts.results) vaultAccountIds.add(row.account_id);
  } catch {
    // vaults 表尚未建立时全部视为未建库。
  }
  const vaultStats = new Map<string, { objects: number; bytes: number }>();
  try {
    const stats = await db
      .prepare(
        `SELECT v.account_id AS accountId, COUNT(*) AS objects,
          COALESCE(SUM(LENGTH(o.ciphertext)),0) AS bytes
        FROM vaults v JOIN vault_objects o
          ON o.vault_id=v.vault_id AND o.generation_id=v.active_generation_id
        WHERE o.deleted_at IS NULL
        GROUP BY v.account_id`,
      )
      .all<{ accountId: string; objects: number; bytes: number }>();
    for (const row of stats.results)
      vaultStats.set(row.accountId, { objects: row.objects, bytes: row.bytes });
  } catch {
    // 密码库表尚未建立时元数据统计为 0。
  }
  const users = rows.results.map((row) => {
    const pendingDeletionAt = row.pendingDeletionAt ?? null;
    const stats = vaultStats.get(row.id);
    return {
      id: row.id,
      email: row.email,
      role: row.role,
      active: row.inviteActive === 1 && pendingDeletionAt === null,
      emailVerified: row.emailVerified === 1,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      activeSessions: row.activeSessions,
      lastSessionAt: row.lastSessionAt ?? null,
      hasVault: vaultAccountIds.has(row.id),
      vaultObjectCount: stats?.objects ?? 0,
      vaultCiphertextBytes: stats?.bytes ?? 0,
      pendingDeletionAt,
    };
  });
  return c.json({ users });
});

async function targetUserById(db: D1Database, userId: string) {
  return db
    .prepare("SELECT id, email FROM auth_user WHERE id=?")
    .bind(userId)
    .first<{ id: string; email: string }>();
}

// ---------------------------------------------------------------------------
// 禁用 / 启用用户：禁用时同步踢掉目标用户全部会话。
// ---------------------------------------------------------------------------
adminRoutes.post("/api/v1/admin/users/:userId/active", async (c) => {
  const identity = c.get("adminIdentity");
  const userId = c.req.param("userId");
  const parsed = adminToggleUserActiveSchema.safeParse(await readJsonBody(c));
  if (!parsed.success)
    return c.json(
      { error: { code: "ADMIN_400", message: "请求参数无效" } },
      400,
    );
  const target = await targetUserById(c.env.KEYORA_DB, userId);
  if (!target)
    return c.json({ error: { code: "ADMIN_404", message: "用户不存在" } }, 404);
  const pendingDeletion = await firstSafe<{ account_id: string }>(
    c.env.KEYORA_DB,
    "SELECT account_id FROM account_deletions WHERE account_id=? AND completed_at IS NULL",
    target.id,
  );
  if (pendingDeletion)
    return c.json(
      {
        error: {
          code: "ADMIN_400",
          message: "该账户处于待注销状态，无法修改启用状态",
        },
      },
      400,
    );
  const active = parsed.data.active;
  if (!active && target.id === identity.accountId)
    return c.json(
      { error: { code: "ADMIN_400", message: "不能禁用当前登录的账户" } },
      400,
    );
  await c.env.KEYORA_DB.prepare(
    "INSERT INTO invites(email,active) VALUES(?,?) ON CONFLICT(email) DO UPDATE SET active=excluded.active",
  )
    .bind(target.email, active ? 1 : 0)
    .run();
  let revokedSessions = 0;
  if (!active) {
    const result = await c.env.KEYORA_DB.prepare(
      "DELETE FROM auth_session WHERE userId=?",
    )
      .bind(target.id)
      .run();
    revokedSessions = result.meta.changes ?? 0;
  }
  scheduleAdminLog(backgroundContext(c), c.env.KEYORA_DB, {
    category: "admin",
    level: active ? "info" : "warn",
    event: active ? "user_enabled" : "user_disabled",
    message: active
      ? `管理员启用了用户 ${target.email}`
      : `管理员禁用了用户 ${target.email} 并踢出其全部会话`,
    actorUserId: identity.accountId,
    actorEmail: identity.email,
    targetEmail: target.email,
    ip: c.req.header("cf-connecting-ip") ?? "local",
    userAgent: c.req.header("user-agent") ?? null,
    detail: { active, revokedSessions },
  });
  return c.json({
    userId: target.id,
    email: target.email,
    active,
    revokedSessions,
  });
});

// ---------------------------------------------------------------------------
// 踢出用户会话：对自己操作时保留当前会话，避免管理员自踢下线。
// ---------------------------------------------------------------------------
adminRoutes.post("/api/v1/admin/users/:userId/revoke-sessions", async (c) => {
  const identity = c.get("adminIdentity");
  const userId = c.req.param("userId");
  const target = await targetUserById(c.env.KEYORA_DB, userId);
  if (!target)
    return c.json({ error: { code: "ADMIN_404", message: "用户不存在" } }, 404);
  const self = target.id === identity.accountId;
  const result = self
    ? await c.env.KEYORA_DB.prepare(
        "DELETE FROM auth_session WHERE userId=? AND id<>?",
      )
        .bind(target.id, identity.sessionId)
        .run()
    : await c.env.KEYORA_DB.prepare("DELETE FROM auth_session WHERE userId=?")
        .bind(target.id)
        .run();
  const revokedSessions = result.meta.changes ?? 0;
  scheduleAdminLog(backgroundContext(c), c.env.KEYORA_DB, {
    category: "admin",
    level: "warn",
    event: "sessions_revoked_by_admin",
    message: `管理员踢出了 ${self ? "自己" : target.email} 的其他会话`,
    actorUserId: identity.accountId,
    actorEmail: identity.email,
    targetEmail: target.email,
    ip: c.req.header("cf-connecting-ip") ?? "local",
    userAgent: c.req.header("user-agent") ?? null,
    detail: { self, revokedSessions },
  });
  return c.json({ userId: target.id, email: target.email, revokedSessions });
});

// ---------------------------------------------------------------------------
// 限流查看与解除。
// ---------------------------------------------------------------------------
adminRoutes.get("/api/v1/admin/rate-limits", async (c) => {
  const rows = await c.env.KEYORA_DB.prepare(
    "SELECT key, count, resetAt FROM auth_limits WHERE resetAt>? ORDER BY resetAt DESC LIMIT 500",
  )
    .bind(Date.now())
    .all<{ key: string; count: number; resetAt: number }>();
  return c.json({ items: rows.results });
});

adminRoutes.post("/api/v1/admin/rate-limits/clear", async (c) => {
  const identity = c.get("adminIdentity");
  const parsed = adminClearRateLimitSchema.safeParse(await readJsonBody(c));
  if (!parsed.success || (!parsed.data.all && !parsed.data.key))
    return c.json(
      {
        error: { code: "ADMIN_400", message: "请指定要解除的限流键或清空全部" },
      },
      400,
    );
  let cleared = 0;
  if (parsed.data.all)
    cleared =
      (await c.env.KEYORA_DB.prepare("DELETE FROM auth_limits").run()).meta
        .changes ?? 0;
  else
    cleared =
      (
        await c.env.KEYORA_DB.prepare("DELETE FROM auth_limits WHERE key=?")
          .bind(parsed.data.key ?? "")
          .run()
      ).meta.changes ?? 0;
  scheduleAdminLog(backgroundContext(c), c.env.KEYORA_DB, {
    category: "admin",
    level: "info",
    event: "rate_limits_cleared",
    message: parsed.data.all
      ? "管理员清空了全部限流记录"
      : "管理员解除了限流记录",
    actorUserId: identity.accountId,
    actorEmail: identity.email,
    ip: c.req.header("cf-connecting-ip") ?? "local",
    userAgent: c.req.header("user-agent") ?? null,
    detail: {
      all: parsed.data.all === true,
      key: parsed.data.key ?? null,
      cleared,
    },
  });
  return c.json({ cleared });
});

// ---------------------------------------------------------------------------
// 手动执行定时维护：账户注销清理 / 回收站清理 / 恢复清理 / 日志清理。
// ---------------------------------------------------------------------------
adminRoutes.post("/api/v1/admin/cron/run", async (c) => {
  const identity = c.get("adminIdentity");
  const ranAt = Date.now();
  const tasks = await Promise.allSettled([
    cleanPendingAccountDeletions(c.env.KEYORA_DB),
    purgeExpiredTrash(c.env.KEYORA_DB),
    purgeExpiredRestores(c.env.KEYORA_DB),
  ]);
  const logs = await purgeAdminLogs(c.env.KEYORA_DB);
  const failed = tasks.some((task) => task.status === "rejected");
  scheduleAdminLog(backgroundContext(c), c.env.KEYORA_DB, {
    category: "cron",
    level: failed ? "error" : "info",
    event: "manual_cron_run",
    message: failed
      ? "管理员手动执行维护，部分任务失败"
      : "管理员手动执行维护完成",
    actorUserId: identity.accountId,
    actorEmail: identity.email,
    ip: c.req.header("cf-connecting-ip") ?? "local",
    userAgent: c.req.header("user-agent") ?? null,
    detail: {
      failed,
      tasks: tasks.map((task) =>
        task.status === "fulfilled" ? "ok" : "failed",
      ),
      logs,
    },
  });
  return c.json({ ranAt, logs });
});
