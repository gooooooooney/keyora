import { Hono } from "hono";

const app = new Hono();

app.use("*", async (context, next) => {
  context.header("Cache-Control", "no-store");
  context.header("X-Content-Type-Options", "nosniff");
  await next();
});

app.get("/api/health", (context) =>
  context.json({ status: "ok", service: "keyora" }),
);
app.notFound((context) =>
  context.json({ error: { code: "NOT_FOUND", message: "接口不存在" } }, 404),
);
app.onError((_error, context) =>
  context.json(
    { error: { code: "INTERNAL_ERROR", message: "请求失败，请稍后重试" } },
    500,
  ),
);

export default app;
