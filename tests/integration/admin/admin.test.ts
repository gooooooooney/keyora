import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import baseMigration from "../../../migrations/0001_p03.sql?raw";
import authMigration from "../../../migrations/0002_p04.sql?raw";
import accessMigration from "../../../migrations/0003_p04_password.sql?raw";
import envelopeMigration from "../../../migrations/0004_p05_vault.sql?raw";
import syncMigration from "../../../migrations/0005_p05_sync.sql?raw";
import deletionMigration from "../../../migrations/0006_p06_account_deletion.sql?raw";
import adminLogsMigration from "../../../migrations/0007_admin_logs.sql?raw";
import {
  adminLogsResponseSchema,
  adminOverviewSchema,
  adminRateLimitsResponseSchema,
  adminRunCronResultSchema,
  adminUsersResponseSchema,
} from "../../../src/contracts/admin";
import {
  LOG_MAX_ROWS,
  LOG_RETENTION_DAYS,
  purgeAdminLogs,
  sanitizeDetail,
  writeAdminLog,
} from "../../../src/worker/admin/logger";
import { accountStatements } from "../../../src/worker/auth/provision";
import app from "../../../src/worker/index";
import { captureOutgoingEmails } from "../helpers/email-otp";

// 管理后台用例包含后台日志落库等待与邀请/OTP 流程，整体放宽超时。
vi.setConfig({ testTimeout: 30_000 });

const base = "https://keyora.test";
const rootEmail = "root@example.com";
const rootPassword = "fictional-root-password";
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  AUTH_SECRET: "fictional-auth-secret-for-local-tests-only-123456",
  AUTH_ORIGIN: base,
};
/** 配置了邮件服务的绑定，用于邀请与 OTP 用例。 */
const emailBindings = {
  ...bindings,
  RESEND_API_KEY: "fictional-resend-api-key-for-integration-tests",
};

type RequestEnv = typeof bindings;
function adminRequest(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    cookie?: string;
  } = {},
) {
  const { method = "GET", body, cookie } = options;
  return app.request(
    `${base}/api/v1/admin${path}`,
    {
      method,
      headers: {
        origin: base,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
    bindings,
  );
}

function authRequest(
  path: string,
  body?: unknown,
  cookie?: string,
  requestEnv: RequestEnv = bindings,
) {
  return app.request(
    `${base}/api/v1/auth${path}`,
    {
      method: body ? "POST" : "GET",
      headers: {
        origin: base,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    requestEnv,
  );
}

/** 根管理员会话只登录一次（限流 10 次/300 秒），跨用例复用。 */
let rootCookie = "";
async function superadminCookie(): Promise<string> {
  if (rootCookie) return rootCookie;
  const response = await authRequest("/sign-in/email", {
    email: rootEmail,
    password: rootPassword,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  rootCookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  return rootCookie;
}

/** 邀请一个新成员并通过邮箱验证码登录；每个用例使用独立邮箱避免限频冲突。 */
async function createMember(memberEmail: string): Promise<{
  cookie: string;
  otp: string;
}> {
  const root = await superadminCookie();
  const capture = captureOutgoingEmails();
  try {
    const invite = await authRequest(
      "/admin/invite",
      { email: memberEmail },
      root,
    );
    expect(invite.status, await invite.clone().text()).toBe(201);
    const send = await authRequest(
      "/email-otp/send-verification-otp",
      { email: memberEmail, type: "sign-in" },
      undefined,
      emailBindings,
    );
    expect(send.status, await send.clone().text()).toBe(200);
    const otp = await capture.otpForEventually(memberEmail);
    const signIn = await authRequest(
      "/sign-in/email-otp",
      { email: memberEmail, otp },
      undefined,
      emailBindings,
    );
    expect(signIn.status, await signIn.clone().text()).toBe(200);
    return {
      cookie: signIn.headers.get("set-cookie")?.split(";")[0] ?? "",
      otp,
    };
  } finally {
    capture.restore();
  }
}

async function findUserId(memberEmail: string): Promise<string> {
  const row = await env.KEYORA_DB.prepare(
    "SELECT id FROM auth_user WHERE email=?",
  )
    .bind(memberEmail)
    .first<{ id: string }>();
  if (!row) throw new Error(`找不到用户 ${memberEmail}`);
  return row.id;
}

/** 等待后台日志落库（写入通过 waitUntil / 浮动 Promise 异步执行）。 */
async function waitForLogRow(
  sql: string,
  ...params: (string | number)[]
): Promise<Record<string, unknown>> {
  return vi.waitFor(
    async () => {
      const row = await env.KEYORA_DB.prepare(sql)
        .bind(...params)
        .first<Record<string, unknown>>();
      expect(row).not.toBeNull();
      return row as Record<string, unknown>;
    },
    { timeout: 5000, interval: 50 },
  );
}

beforeAll(async () => {
  await import("../../../src/worker/auth/service");
  const sql = [
    baseMigration,
    authMigration,
    accessMigration,
    envelopeMigration,
    syncMigration,
    deletionMigration,
    adminLogsMigration,
  ].join("\n");
  for (const statement of sql
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await env.KEYORA_DB.prepare(statement).run();
  // 根管理员账户只引导一次，后续用例保留该账户与会话。
  const seed = await accountStatements({
    email: rootEmail,
    password: rootPassword,
    authority: { kind: "bootstrap" },
  });
  await env.KEYORA_DB.batch(
    seed.map((statement) =>
      env.KEYORA_DB.prepare(statement.sql).bind(...statement.params),
    ),
  );
}, 60_000);

beforeEach(async () => {
  // 保留根管理员账户与会话（跨用例复用），清理其余业务数据。
  await env.KEYORA_DB.batch([
    env.KEYORA_DB.prepare(
      "DELETE FROM auth_session WHERE userId != (SELECT id FROM auth_user WHERE email=?)",
    ).bind(rootEmail),
    env.KEYORA_DB.prepare("DELETE FROM auth_user WHERE email != ?").bind(
      rootEmail,
    ),
    env.KEYORA_DB.prepare("DELETE FROM auth_verification"),
    env.KEYORA_DB.prepare("DELETE FROM auth_limits"),
    env.KEYORA_DB.prepare("DELETE FROM account_deletions"),
    env.KEYORA_DB.prepare("DELETE FROM admin_logs"),
    env.KEYORA_DB.prepare("DELETE FROM vault_objects"),
    env.KEYORA_DB.prepare("DELETE FROM vault_key_envelopes"),
    env.KEYORA_DB.prepare("DELETE FROM generations"),
    env.KEYORA_DB.prepare("DELETE FROM vaults"),
  ]);
});

afterEach(() => vi.restoreAllMocks());

it("rejects anonymous and non-superadmin access to every admin endpoint", async () => {
  expect((await adminRequest("/overview")).status).toBe(401);
  expect((await adminRequest("/logs")).status).toBe(401);
  expect(
    (
      await adminRequest("/logs/purge", {
        method: "POST",
        body: { mode: "expired" },
      })
    ).status,
  ).toBe(401);
  // 缺少 origin / 凭据的变更请求直接 403
  const noOrigin = await app.request(
    `${base}/api/v1/admin/logs/purge`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "expired" }),
    },
    bindings,
  );
  expect(noOrigin.status).toBe(403);
  const member = await createMember("guard-member@example.com");
  expect(
    (await adminRequest("/overview", { cookie: member.cookie })).status,
  ).toBe(403);
  expect((await adminRequest("/users", { cookie: member.cookie })).status).toBe(
    403,
  );
  expect(
    (
      await adminRequest("/logs/purge", {
        method: "POST",
        body: { mode: "expired" },
        cookie: member.cookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await adminRequest("/users/some-id/active", {
        method: "POST",
        body: { active: false },
        cookie: member.cookie,
      })
    ).status,
  ).toBe(403);
});

it("exposes overview stats and filtered, paginated logs to the superadmin", async () => {
  const root = await superadminCookie();
  const overviewResponse = await adminRequest("/overview", { cookie: root });
  expect(overviewResponse.status, await overviewResponse.clone().text()).toBe(
    200,
  );
  const overview = adminOverviewSchema.parse(await overviewResponse.json());
  expect(overview.users.total).toBeGreaterThanOrEqual(1);
  expect(overview.users.superadmins).toBe(1);
  expect(overview.users.active).toBeGreaterThanOrEqual(1);
  expect(overview.users.withVault).toBe(0);
  expect(overview.vault.totalObjects).toBe(0);
  expect(overview.vault.totalCiphertextBytes).toBe(0);
  expect(overview.rateLimits.activeCount).toBe(0);
  // 触发两条非轮询接口请求，验证请求摘要日志异步落库且概览计数随之增长
  expect((await adminRequest("/users", { cookie: root })).status).toBe(200);
  expect((await adminRequest("/rate-limits", { cookie: root })).status).toBe(
    200,
  );
  await vi.waitFor(
    async () => {
      const again = adminOverviewSchema.parse(
        await (await adminRequest("/overview", { cookie: root })).json(),
      );
      expect(again.logs.total).toBeGreaterThanOrEqual(2);
      expect(again.logs.last24hRequests).toBeGreaterThanOrEqual(2);
    },
    { timeout: 5000, interval: 50 },
  );
  const logsResponse = await adminRequest("/logs?limit=5", { cookie: root });
  expect(logsResponse.status).toBe(200);
  const logs = adminLogsResponseSchema.parse(await logsResponse.json());
  expect(logs.limit).toBe(5);
  expect(logs.offset).toBe(0);
  expect(logs.items.length).toBeLessThanOrEqual(5);
  expect(logs.total).toBeGreaterThanOrEqual(logs.items.length);
  for (let index = 1; index < logs.items.length; index++)
    expect(logs.items[index - 1]?.createdAt).toBeGreaterThanOrEqual(
      logs.items[index]?.createdAt ?? 0,
    );
  // 分类 / 级别 / 关键词 / since 过滤
  const httpLogs = adminLogsResponseSchema.parse(
    await (await adminRequest("/logs?category=http", { cookie: root })).json(),
  );
  expect(httpLogs.items.length).toBeGreaterThan(0);
  expect(httpLogs.items.every((entry) => entry.category === "http")).toBe(true);
  const infoLogs = adminLogsResponseSchema.parse(
    await (await adminRequest("/logs?level=info", { cookie: root })).json(),
  );
  expect(infoLogs.items.every((entry) => entry.level === "info")).toBe(true);
  const searched = adminLogsResponseSchema.parse(
    await (
      await adminRequest("/logs?search=http_request", { cookie: root })
    ).json(),
  );
  expect(searched.total).toBeGreaterThan(0);
  const sinceLogs = adminLogsResponseSchema.parse(
    await (
      await adminRequest(`/logs?since=${Date.now() - 60_000}`, { cookie: root })
    ).json(),
  );
  expect(sinceLogs.total).toBeGreaterThan(0);
  // 分页 offset
  const firstPage = adminLogsResponseSchema.parse(
    await (await adminRequest("/logs?limit=1", { cookie: root })).json(),
  );
  const secondPage = adminLogsResponseSchema.parse(
    await (
      await adminRequest("/logs?limit=1&offset=1", { cookie: root })
    ).json(),
  );
  expect(firstPage.items[0]?.id).not.toBe(secondPage.items[0]?.id);
  // 非法参数返回 400
  expect((await adminRequest("/logs?limit=201", { cookie: root })).status).toBe(
    400,
  );
  expect((await adminRequest("/logs?limit=0", { cookie: root })).status).toBe(
    400,
  );
  expect((await adminRequest("/logs?offset=-1", { cookie: root })).status).toBe(
    400,
  );
  expect(
    (await adminRequest("/logs?level=bogus", { cookie: root })).status,
  ).toBe(400);
  expect(
    (await adminRequest("/logs?since=not-a-number", { cookie: root })).status,
  ).toBe(400);
});

it("lists user metadata including vault statistics without exposing secrets", async () => {
  const root = await superadminCookie();
  const memberEmail = "vaulted-member@example.com";
  await createMember(memberEmail);
  const memberId = await findUserId(memberEmail);
  // 构造密码库元数据（伪造密文行，验证只输出数量与字节）
  const vaultId = crypto.randomUUID();
  const generationId = crypto.randomUUID();
  await env.KEYORA_DB.batch([
    env.KEYORA_DB.prepare(
      "INSERT INTO vaults(account_id,vault_id,active_generation_id,vault_revision,key_revision) VALUES(?,?,?,?,?)",
    ).bind(memberId, vaultId, generationId, 0, 1),
    env.KEYORA_DB.prepare(
      "INSERT INTO generations(vault_id,generation_id,state,staging_revision,created_at) VALUES(?,?,?,?,?)",
    ).bind(vaultId, generationId, "current", 0, Date.now()),
    env.KEYORA_DB.prepare(
      "INSERT INTO vault_objects(vault_id,generation_id,object_id,kind,object_revision,nonce,ciphertext) VALUES(?,?,?,?,?,?,?)",
    ).bind(
      vaultId,
      generationId,
      crypto.randomUUID(),
      "record",
      1,
      "fictional-nonce-value",
      "topsecret-ciphertext-payload",
    ),
  ]);
  const response = await adminRequest("/users", { cookie: root });
  expect(response.status, await response.clone().text()).toBe(200);
  const text = await response.text();
  const users = adminUsersResponseSchema.parse(JSON.parse(text));
  const rootRow = users.users.find((user) => user.email === rootEmail);
  const memberRow = users.users.find((user) => user.email === memberEmail);
  expect(rootRow?.role).toBe("superadmin");
  expect(rootRow?.active).toBe(true);
  expect(rootRow?.activeSessions).toBeGreaterThanOrEqual(1);
  expect(rootRow?.hasVault).toBe(false);
  expect(memberRow?.role).toBe("member");
  expect(memberRow?.active).toBe(true);
  expect(memberRow?.emailVerified).toBe(true);
  expect(memberRow?.hasVault).toBe(true);
  expect(memberRow?.vaultObjectCount).toBe(1);
  expect(memberRow?.vaultCiphertextBytes).toBe(
    "topsecret-ciphertext-payload".length,
  );
  // 响应绝不包含密文、nonce 或密码哈希
  expect(text).not.toContain("topsecret-ciphertext-payload");
  expect(text).not.toContain("fictional-nonce-value");
  const hashRow = await env.KEYORA_DB.prepare(
    "SELECT password FROM auth_account WHERE userId=(SELECT id FROM auth_user WHERE email=?)",
  )
    .bind(rootEmail)
    .first<{ password: string }>();
  expect(hashRow?.password).toBeTruthy();
  expect(text).not.toContain(hashRow?.password ?? "");
});

it("disables users, kicks all their sessions and refuses self-disable", async () => {
  const root = await superadminCookie();
  const memberEmail = "disable-member@example.com";
  const { cookie: memberCookie } = await createMember(memberEmail);
  const memberId = await findUserId(memberEmail);
  const rootId = await findUserId(rootEmail);
  // 不能禁用自己
  const selfResponse = await adminRequest(`/users/${rootId}/active`, {
    method: "POST",
    body: { active: false },
    cookie: root,
  });
  expect(selfResponse.status).toBe(400);
  expect(await selfResponse.json()).toMatchObject({
    error: { code: "ADMIN_400" },
  });
  // 参数校验
  expect(
    (
      await adminRequest(`/users/${memberId}/active`, {
        method: "POST",
        body: { active: "yes" },
        cookie: root,
      })
    ).status,
  ).toBe(400);
  // 用户不存在
  expect(
    (
      await adminRequest("/users/does-not-exist/active", {
        method: "POST",
        body: { active: false },
        cookie: root,
      })
    ).status,
  ).toBe(404);
  // 禁用成员并踢下线
  const response = await adminRequest(`/users/${memberId}/active`, {
    method: "POST",
    body: { active: false },
    cookie: root,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const result = await response.json<{
    userId: string;
    active: boolean;
    revokedSessions: number;
  }>();
  expect(result.userId).toBe(memberId);
  expect(result.active).toBe(false);
  expect(result.revokedSessions).toBeGreaterThanOrEqual(1);
  expect(
    await (await authRequest("/get-session", undefined, memberCookie)).json(),
  ).toBeNull();
  const disabledRow = await env.KEYORA_DB.prepare(
    "SELECT active FROM invites WHERE email=?",
  )
    .bind(memberEmail)
    .first<{ active: number }>();
  expect(disabledRow?.active).toBe(0);
  // 审计日志已写入
  await waitForLogRow(
    "SELECT id FROM admin_logs WHERE category='admin' AND event='user_disabled' AND target_email=?",
    memberEmail,
  );
  // 重新启用
  const enable = await adminRequest(`/users/${memberId}/active`, {
    method: "POST",
    body: { active: true },
    cookie: root,
  });
  expect(enable.status).toBe(200);
  expect(await enable.json()).toMatchObject({
    active: true,
    revokedSessions: 0,
  });
  const enabledRow = await env.KEYORA_DB.prepare(
    "SELECT active FROM invites WHERE email=?",
  )
    .bind(memberEmail)
    .first<{ active: number }>();
  expect(enabledRow?.active).toBe(1);
});

it("revokes a user's sessions while keeping the admin's own session alive", async () => {
  const root = await superadminCookie();
  const memberEmail = "revoke-member@example.com";
  const { cookie: memberCookie } = await createMember(memberEmail);
  const memberId = await findUserId(memberEmail);
  const rootId = await findUserId(rootEmail);
  const response = await adminRequest(`/users/${memberId}/revoke-sessions`, {
    method: "POST",
    body: {},
    cookie: root,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const result = await response.json<{
    userId: string;
    revokedSessions: number;
  }>();
  expect(result.userId).toBe(memberId);
  expect(result.revokedSessions).toBe(1);
  expect(
    await (await authRequest("/get-session", undefined, memberCookie)).json(),
  ).toBeNull();
  // 管理员对自己执行时保留当前会话
  const selfResponse = await adminRequest(`/users/${rootId}/revoke-sessions`, {
    method: "POST",
    body: {},
    cookie: root,
  });
  expect(selfResponse.status).toBe(200);
  expect(await selfResponse.json()).toMatchObject({ revokedSessions: 0 });
  expect((await adminRequest("/overview", { cookie: root })).status).toBe(200);
  await waitForLogRow(
    "SELECT id FROM admin_logs WHERE category='admin' AND event='sessions_revoked_by_admin' AND target_email=?",
    memberEmail,
  );
});

it("lists active rate limits and clears them individually or all at once", async () => {
  const root = await superadminCookie();
  const now = Date.now();
  await env.KEYORA_DB.batch([
    env.KEYORA_DB.prepare(
      "INSERT INTO auth_limits(key,count,resetAt) VALUES(?,?,?)",
    ).bind("login:first@example.com", 2, now + 60_000),
    env.KEYORA_DB.prepare(
      "INSERT INTO auth_limits(key,count,resetAt) VALUES(?,?,?)",
    ).bind("otp-ip:local", 1, now + 30_000),
    env.KEYORA_DB.prepare(
      "INSERT INTO auth_limits(key,count,resetAt) VALUES(?,?,?)",
    ).bind("login:expired@example.com", 5, now - 1000),
  ]);
  const response = await adminRequest("/rate-limits", { cookie: root });
  expect(response.status).toBe(200);
  const parsed = adminRateLimitsResponseSchema.parse(await response.json());
  const keys = parsed.items.map((item) => item.key);
  expect(keys).toContain("login:first@example.com");
  expect(keys).toContain("otp-ip:local");
  expect(keys).not.toContain("login:expired@example.com");
  const clearOne = await adminRequest("/rate-limits/clear", {
    method: "POST",
    body: { key: "login:first@example.com" },
    cookie: root,
  });
  expect(clearOne.status).toBe(200);
  expect(await clearOne.json()).toEqual({ cleared: 1 });
  const clearAll = await adminRequest("/rate-limits/clear", {
    method: "POST",
    body: { all: true },
    cookie: root,
  });
  expect(clearAll.status).toBe(200);
  // 剩余两条（otp-ip 与已过期记录）一并清空
  expect(await clearAll.json()).toEqual({ cleared: 2 });
  expect(
    await (await adminRequest("/rate-limits", { cookie: root })).json(),
  ).toEqual({ items: [] });
  // 既未指定 key 也未指定 all → 400
  expect(
    (
      await adminRequest("/rate-limits/clear", {
        method: "POST",
        body: {},
        cookie: root,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await adminRequest("/rate-limits/clear", {
        method: "POST",
        body: { key: "" },
        cookie: root,
      })
    ).status,
  ).toBe(400);
});

it("runs maintenance tasks on demand and records a cron log", async () => {
  const root = await superadminCookie();
  const response = await adminRequest("/cron/run", {
    method: "POST",
    body: {},
    cookie: root,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const result = adminRunCronResultSchema.parse(await response.json());
  expect(result.ranAt).toBeLessThanOrEqual(Date.now());
  expect(result.logs.totalDeleted).toBeGreaterThanOrEqual(0);
  expect(result.logs.deletedByAge).toBeGreaterThanOrEqual(0);
  expect(result.logs.deletedByCap).toBeGreaterThanOrEqual(0);
  const cronRow = await waitForLogRow(
    "SELECT level FROM admin_logs WHERE category='cron' AND event='manual_cron_run'",
  );
  expect(["info", "error"]).toContain(cronRow.level);
});

it("purges logs by retention window, row cap and full clear", async () => {
  // 固定保留策略常量：14 天 / 20,000 条
  expect(LOG_RETENTION_DAYS).toBe(14);
  expect(LOG_MAX_ROWS).toBe(20_000);
  const db = env.KEYORA_DB;
  const now = Date.now();
  const insert = async (createdAt: number, event: string) => {
    await db
      .prepare(
        "INSERT INTO admin_logs(id,created_at,level,category,event,message) VALUES(?,?,?,?,?,?)",
      )
      .bind(crypto.randomUUID(), createdAt, "info", "http", event, "purge-test")
      .run();
  };
  // 3 条过期（15 天前）+ 5 条“最新”记录（时间戳放到未来，避免与异步日志竞争）
  for (let index = 0; index < 3; index++)
    await insert(now - 15 * 24 * 60 * 60 * 1000, "purge-test-old");
  for (let index = 0; index < 5; index++)
    await insert(now + 60_000 + index, "purge-test-recent");
  const result = await purgeAdminLogs(db, {
    retentionDays: 14,
    maxRows: 3,
    now,
  });
  expect(result.deletedByAge).toBe(3);
  expect(result.deletedByCap).toBeGreaterThanOrEqual(2);
  const remaining = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM admin_logs WHERE event LIKE 'purge-test-%'",
    )
    .first<{ n: number }>();
  expect(remaining?.n).toBe(3);
  // 接口：expired 模式
  const root = await superadminCookie();
  const expired = await adminRequest("/logs/purge", {
    method: "POST",
    body: { mode: "expired" },
    cookie: root,
  });
  expect(expired.status).toBe(200);
  const expiredResult = await expired.json<{
    deletedByAge: number;
    deletedByCap: number;
    totalDeleted: number;
  }>();
  expect(expiredResult.deletedByAge).toBe(0);
  // 接口：all 模式（至少清掉上面剩下的 3 条标记记录）
  const all = await adminRequest("/logs/purge", {
    method: "POST",
    body: { mode: "all" },
    cookie: root,
  });
  expect(all.status).toBe(200);
  const allResult = await all.json<{ totalDeleted: number }>();
  expect(allResult.totalDeleted).toBeGreaterThanOrEqual(3);
  // 非法 mode → 400
  expect(
    (
      await adminRequest("/logs/purge", {
        method: "POST",
        body: { mode: "bogus" },
        cookie: root,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await adminRequest("/logs/purge", {
        method: "POST",
        body: {},
        cookie: root,
      })
    ).status,
  ).toBe(400);
});

it("redacts sensitive fields and truncates oversized details", async () => {
  const sanitized = sanitizeDetail({
    password: "PLAINTEXT-PASSWORD-VALUE",
    nested: {
      masterEnvelope: "ENVELOPE-VALUE",
      sessionToken: "TOKEN-VALUE",
      note: "ok",
    },
    stack: "x".repeat(3000),
    deep: { a: { b: { c: { d: { e: { f: "too-deep" } } } } } },
  }) as {
    password: string;
    nested: { masterEnvelope: string; sessionToken: string; note: string };
    stack: string;
    deep: { a: { b: { c: { d: { e: string } } } } };
  };
  expect(sanitized.password).toBe("[REDACTED]");
  expect(sanitized.nested.masterEnvelope).toBe("[REDACTED]");
  expect(sanitized.nested.sessionToken).toBe("[REDACTED]");
  expect(sanitized.nested.note).toBe("ok");
  expect(sanitized.stack.length).toBeLessThanOrEqual(2001);
  expect(sanitized.deep.a.b.c.d).toBe("[TRUNCATED]");
  // writeAdminLog 落库后 detail 仍保持脱敏
  await writeAdminLog(env.KEYORA_DB, {
    level: "warn",
    category: "auth",
    event: "privacy_probe",
    message: "probe",
    detail: {
      password: "PLAINTEXT-PASSWORD-VALUE",
      otp: "999888",
      ciphertext: "CIPHERTEXT-VALUE",
      recoveryEnvelope: "ENVELOPE-VALUE",
    },
  });
  const row = await waitForLogRow(
    "SELECT detail_json FROM admin_logs WHERE event='privacy_probe'",
  );
  expect(row.detail_json).not.toContain("PLAINTEXT-PASSWORD-VALUE");
  expect(row.detail_json).not.toContain("999888");
  expect(row.detail_json).not.toContain("CIPHERTEXT-VALUE");
  expect(row.detail_json).not.toContain("ENVELOPE-VALUE");
  // 未绑定数据库时安全返回
  await expect(
    writeAdminLog(undefined, {
      level: "info",
      category: "http",
      event: "noop",
      message: "noop",
    }),
  ).resolves.toBeUndefined();
});

it("records sign-in and rate-limit audit logs without credentials", async () => {
  const memberEmail = "locked-member@example.com";
  await createMember(memberEmail);
  // 连续错误密码直到触发 429 限流
  let sawLimited = false;
  for (let attempt = 0; attempt < 12 && !sawLimited; attempt++) {
    const response = await authRequest("/sign-in/email", {
      email: memberEmail,
      password: "totally-wrong-password",
    });
    if (response.status === 429) sawLimited = true;
    else expect([401, 400]).toContain(response.status);
  }
  expect(sawLimited).toBe(true);
  await waitForLogRow(
    "SELECT id FROM admin_logs WHERE category='auth' AND event='rate_limited' AND target_email=?",
    memberEmail,
  );
  await waitForLogRow(
    "SELECT id FROM admin_logs WHERE category='admin' AND event='user_invited' AND target_email=?",
    memberEmail,
  );
});

it("never records passwords, otp codes, session tokens or ciphertext anywhere", async () => {
  const root = await superadminCookie();
  const memberEmail = "privacy-member@example.com";
  const { cookie: memberCookie, otp } = await createMember(memberEmail);
  const cookieToken = memberCookie.split("=")[1] ?? "";
  expect(cookieToken.length).toBeGreaterThan(10);
  await waitForLogRow(
    "SELECT id FROM admin_logs WHERE category='admin' AND event='user_invited' AND target_email=?",
    memberEmail,
  );
  // 给异步 http 日志留出落库时间（GET /logs 不写日志）
  await new Promise((resolve) => setTimeout(resolve, 200));
  const logsResponse = await adminRequest("/logs?limit=200", { cookie: root });
  expect(logsResponse.status).toBe(200);
  const text = await logsResponse.text();
  const logs = adminLogsResponseSchema.parse(JSON.parse(text));
  expect(logs.total).toBeGreaterThan(0);
  const hashRow = await env.KEYORA_DB.prepare(
    "SELECT password FROM auth_account WHERE userId=(SELECT id FROM auth_user WHERE email=?)",
  )
    .bind(rootEmail)
    .first<{ password: string }>();
  expect(hashRow?.password).toBeTruthy();
  // 响应体隐私断言
  expect(text).not.toContain(rootPassword);
  expect(text).not.toContain(hashRow?.password ?? "");
  expect(text).not.toContain(cookieToken);
  expect(text).not.toContain(otp);
  // 数据库全表兜底断言
  const allRows = await env.KEYORA_DB.prepare("SELECT * FROM admin_logs").all();
  const serialized = JSON.stringify(allRows.results);
  expect(serialized).not.toContain(rootPassword);
  expect(serialized).not.toContain(hashRow?.password ?? "");
  expect(serialized).not.toContain(cookieToken);
  expect(serialized).not.toContain(otp);
  expect(serialized).not.toContain("CIPHERTEXT-VALUE");
  // GET /api/v1/admin/logs 本身绝不写入请求日志（避免自动刷新死循环）
  const polled = await env.KEYORA_DB.prepare(
    "SELECT id FROM admin_logs WHERE method='GET' AND path='/api/v1/admin/logs'",
  ).first();
  expect(polled).toBeNull();
  // 登录成功审计存在，但不含任何凭据（beforeEach 会清理旧日志，这里重新登录一次生成新审计）
  const freshLogin = await authRequest("/sign-in/email", {
    email: rootEmail,
    password: rootPassword,
  });
  expect(freshLogin.status).toBe(200);
  const signInRow = await waitForLogRow(
    "SELECT id, detail_json FROM admin_logs WHERE category='auth' AND event='sign_in_password' AND target_email=?",
    rootEmail,
  );
  expect(JSON.stringify(signInRow)).not.toContain(rootPassword);
});
