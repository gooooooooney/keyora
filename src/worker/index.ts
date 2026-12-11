import { Hono } from "hono";
import type { AuthEnvironment } from "./auth/service";

const app = new Hono<{ Bindings: AuthEnvironment }>();

app.use("*", async (context, next) => {
  context.header("Cache-Control", "no-store");
  context.header("X-Content-Type-Options", "nosniff");
  await next();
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
app.notFound((context) =>
  context.json({ error: { code: "NOT_FOUND", message: "接口不存在" } }, 404),
);
app.onError((_error, context) =>
  context.json(
    { error: { code: "INTERNAL_ERROR", message: "请求失败，请稍后重试" } },
    500,
  ),
);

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
    context.waitUntil(
      Promise.all([
        cleanPendingAccountDeletions(env.KEYORA_DB),
        purgeExpiredTrash(env.KEYORA_DB),
        purgeExpiredRestores(env.KEYORA_DB),
      ]),
    );
  },
});
