import type { D1Database } from "@cloudflare/workers-types";
import type { AdminLogCategory, AdminLogLevel } from "../../contracts/admin";
import { scheduleBackground } from "../email/service";

export const LOG_RETENTION_DAYS = 14;
export const LOG_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
export const LOG_MAX_ROWS = 20_000;

export type AdminLogInput = {
  level: AdminLogLevel;
  category: AdminLogCategory;
  event: string;
  message: string;
  method?: string | null;
  path?: string | null;
  status?: number | null;
  durationMs?: number | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  targetEmail?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: unknown;
};

/** 命中即脱敏的敏感键名：密码、密钥、令牌、会话、OTP 与端到端加密材料。 */
const SENSITIVE_KEY_PATTERN =
  /password|secret|token|cookie|authorization|otp|ciphertext|nonce|envelope|master|recovery|private/i;
const MAX_DETAIL_DEPTH = 5;
const MAX_STRING_LENGTH = 2000;
const MAX_DETAIL_JSON_BYTES = 8192;
const MAX_FIELD_LENGTH = {
  event: 128,
  message: 2000,
  method: 16,
  path: 512,
  ip: 128,
  userAgent: 200,
} as const;

function clampText(
  value: string | null | undefined,
  max: number,
): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * 递归脱敏任意日志附加信息：
 * - 敏感键名一律替换为 "[REDACTED]"；
 * - 字符串超长截断；深度超限停止下钻；
 * - 永不抛错，异常输入降级为字符串。
 */
export function sanitizeDetail(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (depth >= MAX_DETAIL_DEPTH) return "[TRUNCATED]";
  if (typeof value === "string")
    return value.length > MAX_STRING_LENGTH
      ? value.slice(0, MAX_STRING_LENGTH)
      : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error)
    return {
      name: value.name,
      message: value.message,
      stack: clampText(value.stack, MAX_STRING_LENGTH),
    };
  if (Array.isArray(value))
    return value.slice(0, 100).map((item) => sanitizeDetail(item, depth + 1));
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value))
      output[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? "[REDACTED]"
        : sanitizeDetail(item, depth + 1);
    return output;
  }
  return String(value);
}

function serializeDetail(detail: unknown): string | null {
  if (detail === undefined || detail === null) return null;
  try {
    const json = JSON.stringify(sanitizeDetail(detail));
    if (!json) return null;
    if (new TextEncoder().encode(json).length <= MAX_DETAIL_JSON_BYTES)
      return json;
    return JSON.stringify({
      truncated: true,
      preview: json.slice(0, MAX_STRING_LENGTH),
    });
  } catch {
    return null;
  }
}

/**
 * 写入一条管理日志。整体 try/catch 静默兜底：
 * admin_logs 表可能尚未迁移，日志绝不影响主业务请求。
 */
export async function writeAdminLog(
  db: D1Database | undefined,
  input: AdminLogInput,
): Promise<void> {
  if (!db) return;
  try {
    await db
      .prepare(
        "INSERT INTO admin_logs(id,created_at,level,category,event,message,method,path,status,duration_ms,actor_user_id,actor_email,target_email,ip,user_agent,detail_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        Date.now(),
        input.level,
        input.category,
        clampText(input.event, MAX_FIELD_LENGTH.event) ?? "unknown",
        clampText(input.message, MAX_FIELD_LENGTH.message) ?? "",
        clampText(input.method, MAX_FIELD_LENGTH.method),
        clampText(input.path, MAX_FIELD_LENGTH.path),
        typeof input.status === "number" ? input.status : null,
        typeof input.durationMs === "number" ? input.durationMs : null,
        clampText(input.actorUserId, 128),
        clampText(input.actorEmail, 254),
        clampText(input.targetEmail, 254),
        clampText(input.ip, MAX_FIELD_LENGTH.ip),
        clampText(input.userAgent, MAX_FIELD_LENGTH.userAgent),
        serializeDetail(input.detail),
      )
      .run();
  } catch {
    // 日志系统绝不阻塞或中断主业务（表不存在、D1 异常等一律吞掉）。
  }
}

/** 通过 `waitUntil` 在后台写入管理日志，永不阻塞响应。调用方传入 `backgroundContext(context)`。 */
export function scheduleAdminLog(
  executionCtx:
    | { waitUntil(promise: Promise<unknown>): void }
    | null
    | undefined,
  db: D1Database | undefined,
  input: AdminLogInput,
): void {
  scheduleBackground(executionCtx, () => writeAdminLog(db, input));
}

export type PurgeAdminLogsOptions = {
  retentionDays?: number;
  maxRows?: number;
  purgeAll?: boolean;
  now?: number;
};

/**
 * 清理管理日志：`purgeAll` 直接清空；否则按保留天数删除过期记录，
 * 再删除超出最新 `maxRows` 条之外的旧记录。整体 try/catch 兜底，绝不抛错。
 */
export async function purgeAdminLogs(
  db: D1Database,
  options: PurgeAdminLogsOptions = {},
): Promise<{
  deletedByAge: number;
  deletedByCap: number;
  totalDeleted: number;
}> {
  const retentionDays = options.retentionDays ?? LOG_RETENTION_DAYS;
  const maxRows = options.maxRows ?? LOG_MAX_ROWS;
  const now = options.now ?? Date.now();
  let deletedByAge = 0;
  let deletedByCap = 0;
  try {
    if (options.purgeAll) {
      const result = await db.prepare("DELETE FROM admin_logs").run();
      deletedByCap = result.meta.changes ?? 0;
    } else {
      const byAge = await db
        .prepare("DELETE FROM admin_logs WHERE created_at < ?")
        .bind(now - retentionDays * 24 * 60 * 60 * 1000)
        .run();
      deletedByAge = byAge.meta.changes ?? 0;
      const byCap = await db
        .prepare(
          "DELETE FROM admin_logs WHERE id NOT IN (SELECT id FROM admin_logs ORDER BY created_at DESC LIMIT ?)",
        )
        .bind(maxRows)
        .run();
      deletedByCap = byCap.meta.changes ?? 0;
    }
  } catch {
    // 清理失败不影响主业务，下一次定时任务会重试。
  }
  return {
    deletedByAge,
    deletedByCap,
    totalDeleted: deletedByAge + deletedByCap,
  };
}
