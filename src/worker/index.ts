import { Hono } from "hono";
import { scheduleAdminLog } from "./admin/logger";
import type { AuthEnvironment } from "./auth/service";
import { backgroundContext } from "./email/service";

const app = new Hono<{ Bindings: AuthEnvironment }>();

app.use("*", async (context, next) => {
  context.header("Cache-Control", "no-store");
  context.header("X-Content-Type-Options", "nosniff");
  await next();
});

// /api/* 请求摘要日志：跳过健康检查与日志轮询接口（防止自动刷新产生死循环日志）。
// 失败时静默兜底，绝不影响主业务；异常堆栈由 onError 单独记录。
app.use("/api/*", async (context, next) => {
  const pathname = new URL(context.req.url).pathname;
  if (
    pathname === "/api/health" ||
    (context.req.method === "GET" &&
      (pathname === "/api/v1/admin/logs" ||
        pathname === "/api/v1/admin/overview"))
  )
    return await next();
  const startedAt = Date.now();
  await next();
  const status = context.res.status;
  scheduleAdminLog(backgroundContext(context), context.env.KEYORA_DB, {
    category: "http",
    level: status >= 500 ? "error" : status >= 400 ? "warn" : "info",
    event: "http_request",
    message: `${context.req.method} ${pathname} ${status}`,
    method: context.req.method,
    path: pathname,
    status,
    durationMs: Date.now() - startedAt,
    ip: context.req.header("cf-connecting-ip") ?? "local",
    userAgent: context.req.header("user-agent")?.slice(0, 200) ?? null,
  });
});

app.get("/api/health", (context) =>
  context.json({ status: "ok", service: "keyora" }),
);
type WorkerHono = Hono<{ Bindings: AuthEnvironment }>;
// 测试环境（app.request）没有 executionCtx，Hono 的 getter 会直接抛错，这里容错读取。
function executionContext(context: {
  executionCtx: unknown;
}): Parameters<WorkerHono["fetch"]>[2] {
  try {
    return context.executionCtx as Parameters<WorkerHono["fetch"]>[2];
  } catch {
    return undefined;
  }
}
app.all("/api/v1/auth/*", async (context) => {
  const { authRoutes } = await import("./auth/routes");
  return authRoutes.fetch(
    context.req.raw,
    context.env,
    executionContext(context),
  );
});
for (const path of ["/api/v1/vault", "/api/v1/vault/*", "/api/v1/account"])
  app.all(path, async (context) => {
    const { vaultRoutes } = await import("./vault/routes");
    return vaultRoutes.fetch(
      context.req.raw,
      context.env,
      executionContext(context),
    );
  });
for (const path of ["/api/v1/admin", "/api/v1/admin/*"])
  app.all(path, async (context) => {
    const { adminRoutes } = await import("./admin/routes");
    return adminRoutes.fetch(
      context.req.raw,
      context.env,
      executionContext(context),
    );
  });
app.notFound((context) =>
  context.json({ error: { code: "NOT_FOUND", message: "接口不存在" } }, 404),
);
app.onError((error, context) => {
  const url = new URL(context.req.url);
  // 记录未处理异常（脱敏后写入），绝不携带请求体等敏感内容。
  scheduleAdminLog(backgroundContext(context), context.env.KEYORA_DB, {
    category: "error",
    level: "error",
    event: "unhandled_error",
    message: error instanceof Error ? error.message : "未处理的异常",
    method: context.req.method,
    path: url.pathname,
    ip: context.req.header("cf-connecting-ip") ?? "local",
    userAgent: context.req.header("user-agent")?.slice(0, 200) ?? null,
    detail: error,
  });
  return context.json(
    { error: { code: "INTERNAL_ERROR", message: "请求失败，请稍后重试" } },
    500,
  );
});

export default Object.assign(app, {
  async scheduled(
    _controller: ScheduledController,
    env: AuthEnvironment,
    context: ExecutionContext,
  ) {
    const { cleanPendingAccountDeletions } = await import(
      "./db/account-deletion"
    );
    const { purgeExpiredTrash } = await import("./db/purge");
    const { purgeExpiredRestores } = await import("./db/restore");
    const { purgeAdminLogs, writeAdminLog } = await import("./admin/logger");
    context.waitUntil(
      (async () => {
        const results = await Promise.allSettled([
          cleanPendingAccountDeletions(env.KEYORA_DB),
          purgeExpiredTrash(env.KEYORA_DB),
          purgeExpiredRestores(env.KEYORA_DB),
          purgeAdminLogs(env.KEYORA_DB),
        ]);
        const failed = results.some((result) => result.status === "rejected");
        const logs =
          results[3].status === "fulfilled"
            ? results[3].value
            : { deletedByAge: 0, deletedByCap: 0, totalDeleted: 0 };
        // 定时任务摘要写一条 cron 日志；失败记录为 error。同样不抛错。
        await writeAdminLog(env.KEYORA_DB, {
          category: "cron",
          level: failed ? "error" : "info",
          event: "scheduled_maintenance",
          message: failed ? "定时维护部分任务失败" : "定时维护完成",
          detail: {
            failed,
            tasks: results.map((result) =>
              result.status === "fulfilled" ? "ok" : "failed",
            ),
            logs,
          },
        });
      })(),
    );
  },
});
