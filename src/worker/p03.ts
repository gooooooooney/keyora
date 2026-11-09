import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import { p03ChunkSchema, p03CommitSchema } from "../contracts/p03";
import {
  type AccountId,
  accountIdSchema,
  generationIdSchema,
} from "../core/crypto/protocol";
import {
  commitObjectMutation,
  RequestIdReuseError,
  VaultConflictError,
} from "./db/mutations";
import {
  commitRestoreGeneration,
  createRestoreGeneration,
  freezeRestoreGeneration,
  RestoreStateError,
  uploadRestoreChunk,
} from "./db/restore";
import { readVaultSnapshot } from "./db/snapshot";

const cookieName = "__Host-keyora-p03";
const app = new Hono<{
  Bindings: {
    KEYORA_DB: D1Database;
    P03_ACCESS_TOKEN: string;
    P03_SESSION_SECRET: string;
  };
  Variables: { accountId: AccountId };
}>();

app.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  await next();
});

app.get("/api/health", async (c) => {
  await c.env.KEYORA_DB.prepare("SELECT 1").first();
  return c.json({ status: "ok", mode: "p03-test", database: "connected" });
});

app.use("/api/p03/*", bodyLimit({ maxSize: 256 * 1024 }));
app.use("/api/p03/*", async (c, next) => {
  const token = c.env.P03_ACCESS_TOKEN;
  if (
    !token ||
    token.length < 32 ||
    !c.env.P03_SESSION_SECRET ||
    c.env.P03_SESSION_SECRET.length < 32 ||
    c.env.P03_SESSION_SECRET === token
  )
    return c.json({ error: "测试环境尚未配置访问码" }, 503);
  if (c.req.header("Authorization") !== `Bearer ${token}`)
    return c.json({ error: "测试访问码无效，请使用专用测试链接" }, 401);
  if (
    c.req.method !== "GET" &&
    c.req.header("Origin") !== new URL(c.req.url).origin
  )
    return c.json({ error: "请求来源不匹配" }, 403);
  await next();
});

app.post("/api/p03/session", async (c) => {
  const signed = await getSignedCookie(c, c.env.P03_SESSION_SECRET, cookieName);
  const existing = accountIdSchema.safeParse(signed);
  if (existing.success) {
    const snapshot = await readVaultSnapshot(c.env.KEYORA_DB, existing.data);
    if (snapshot) return c.json(snapshot);
  }
  const accountId = accountIdSchema.parse(crypto.randomUUID());
  const vaultId = crypto.randomUUID();
  const generationId = crypto.randomUUID();
  await c.env.KEYORA_DB.batch([
    c.env.KEYORA_DB.prepare(
      "INSERT INTO generations (vault_id, generation_id, state, created_at) VALUES (?, ?, 'current', ?)",
    ).bind(vaultId, generationId, Date.now()),
    c.env.KEYORA_DB.prepare(
      "INSERT INTO vaults (account_id, vault_id, active_generation_id, vault_revision, key_revision) VALUES (?, ?, ?, 0, 1)",
    ).bind(accountId, vaultId, generationId),
  ]);
  await setSignedCookie(c, cookieName, accountId, c.env.P03_SESSION_SECRET, {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
    maxAge: 86400,
  });
  return c.json(await readVaultSnapshot(c.env.KEYORA_DB, accountId));
});

app.use("/api/p03/*", async (c, next) => {
  const signed = await getSignedCookie(c, c.env.P03_SESSION_SECRET, cookieName);
  const parsed = accountIdSchema.safeParse(signed);
  if (!parsed.success)
    return c.json({ error: "测试会话已过期，请重新连接" }, 401);
  c.set("accountId", parsed.data);
  await next();
});

app.get("/api/p03/snapshot", async (c) =>
  c.json(await readVaultSnapshot(c.env.KEYORA_DB, c.get("accountId"))),
);
app.post("/api/p03/mutations", async (c) =>
  c.json(
    await commitObjectMutation(
      c.env.KEYORA_DB,
      c.get("accountId"),
      await c.req.json(),
    ),
  ),
);
app.post("/api/p03/restores", async (c) =>
  c.json(
    await createRestoreGeneration(
      c.env.KEYORA_DB,
      c.get("accountId"),
      generationIdSchema.parse(crypto.randomUUID()),
    ),
  ),
);
app.post("/api/p03/restores/:generation/chunks", async (c) => {
  const input = p03ChunkSchema.parse(await c.req.json());
  return c.json(
    await uploadRestoreChunk(
      c.env.KEYORA_DB,
      c.get("accountId"),
      generationIdSchema.parse(c.req.param("generation")),
      input.chunkId,
      input.expectedStagingRevision,
      input.objects,
    ),
  );
});
app.post("/api/p03/restores/:generation/freeze", async (c) =>
  c.json(
    await freezeRestoreGeneration(
      c.env.KEYORA_DB,
      c.get("accountId"),
      generationIdSchema.parse(c.req.param("generation")),
    ),
  ),
);
app.post("/api/p03/restores/:generation/commit", async (c) => {
  const input = p03CommitSchema.parse(await c.req.json());
  return c.json(
    await commitRestoreGeneration(c.env.KEYORA_DB, c.get("accountId"), {
      ...input,
      generationId: generationIdSchema.parse(c.req.param("generation")),
    }),
  );
});

app.notFound((c) => c.json({ error: "接口不存在" }, 404));
app.onError((error, c) => {
  if (
    error instanceof z.ZodError ||
    error instanceof SyntaxError ||
    error instanceof TypeError
  )
    return c.json({ error: "测试请求格式无效" }, 400);
  if (
    error instanceof VaultConflictError ||
    error instanceof RequestIdReuseError ||
    error instanceof RestoreStateError
  )
    return c.json({ error: error.message }, 409);
  return c.json({ error: "测试请求失败，请重新连接后再试" }, 500);
});

export default app;
