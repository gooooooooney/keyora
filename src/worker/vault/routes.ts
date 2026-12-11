import { APIError } from "better-auth/api";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { deleteAccountSchema } from "../../contracts/account-deletion";
import {
  restoreChunkSchema,
  restoreCommitSchema,
  restoreStartSchema,
} from "../../contracts/restore";
import {
  createVaultSchema,
  objectBatchSchema,
  objectMutationSchema,
  rotateVaultKeysSchema,
  VAULT_LIMITS,
} from "../../contracts/vault";
import { generationIdSchema } from "../../core/crypto/protocol";
import { permit } from "../auth/limits";
import {
  isAllowedMutationRequest,
  isMobileClientRequest,
} from "../auth/request-guard";
import { type AuthEnvironment, createAuth } from "../auth/service";
import { readAccountIdentity } from "../auth/session";
import {
  cleanDeletedAccount,
  requestAccountDeletion,
} from "../db/account-deletion";
import { createAccountVault, readCommittedRequest } from "../db/account-vault";
import { commitObjectBatch } from "../db/batches";
import {
  commitProductionObjectMutation,
  VaultCapacityError,
} from "../db/capacity";
import { RequestIdReuseError, VaultConflictError } from "../db/mutations";
import {
  commitRestoreGeneration,
  createRestoreGeneration,
  freezeRestoreGeneration,
  RestoreStateError,
  uploadRestoreChunk,
} from "../db/restore";
import { readAccountVault } from "../db/snapshot";
import { rotateVaultKeys } from "../db/vault-keys";
import {
  backgroundContext,
  scheduleBackground,
  sendSecurityAlertEmail,
} from "../email/service";

export const vaultRoutes = new Hono<{ Bindings: AuthEnvironment }>();
vaultRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  await next();
});
vaultRoutes.use(
  "/api/v1/vault",
  bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) =>
      c.json({ error: { code: "VAULT_413", message: "请求内容过大" } }, 413),
  }),
);
vaultRoutes.use(
  "/api/v1/account",
  bodyLimit({
    maxSize: 2048,
    onError: (c) =>
      c.json({ error: { code: "VAULT_413", message: "请求内容过大" } }, 413),
  }),
);
vaultRoutes.use("/api/v1/vault/*", async (c, next) => {
  const size =
    new URL(c.req.url).pathname === "/api/v1/vault/batches"
      ? VAULT_LIMITS.batchBodyBytes
      : 256 * 1024;
  return bodyLimit({
    maxSize: size,
    onError: (context) =>
      context.json(
        { error: { code: "VAULT_413", message: "请求内容过大" } },
        413,
      ),
  })(c, next);
});
vaultRoutes.all("*", async (c) => {
  const path = new URL(c.req.url).pathname;
  const root = path === "/api/v1/vault";
  const restoreStart = path === "/api/v1/vault/restores";
  const restore =
    /^\/api\/v1\/vault\/restores\/([^/]+)\/(chunks|freeze|commit)$/.exec(path);
  const deletion = path === "/api/v1/account";
  const keys = path === "/api/v1/vault/keys";
  const mutation = path === "/api/v1/vault/mutations";
  const batch = path === "/api/v1/vault/batches";
  const request = /^\/api\/v1\/vault\/requests\/([^/]+)$/.exec(path);
  const fail = (status: 400 | 401 | 403 | 404 | 409 | 429 | 503) =>
    c.json(
      {
        error: {
          code: `VAULT_${status}`,
          message:
            status === 409
              ? "密码库已变化，请刷新后核对"
              : status === 503
                ? "密码库服务暂不可用"
                : "请求未完成，请检查登录状态与输入",
        },
      },
      status,
    );
  if (
    !(
      (root && (c.req.method === "GET" || c.req.method === "POST")) ||
      ((mutation || batch || restoreStart || restore) &&
        c.req.method === "POST") ||
      (request && c.req.method === "GET") ||
      (keys && c.req.method === "PUT") ||
      (deletion && c.req.method === "DELETE")
    )
  )
    return fail(404);
  if (
    !c.env.KEYORA_DB ||
    !c.env.AUTH_SECRET ||
    c.env.AUTH_SECRET.length < 32 ||
    !c.env.AUTH_ORIGIN
  )
    return fail(503);
  if (new URL(c.req.url).origin !== c.env.AUTH_ORIGIN) return fail(403);
  if (
    c.req.method !== "GET" &&
    !isAllowedMutationRequest({
      headers: c.req.raw.headers,
      authOrigin: c.env.AUTH_ORIGIN,
    })
  )
    return fail(403);
  try {
    const auth = createAuth(c.env);
    const account = await readAccountIdentity({
      auth,
      db: c.env.KEYORA_DB,
      headers: c.req.raw.headers,
    });
    if (!account) return fail(401);
    const identity = account;
    async function reauthenticate(operation: string, password: string) {
      if (
        !(await permit(
          c.env.KEYORA_DB,
          `${operation}:${identity.accountId}`,
          5,
          300,
        ))
      )
        return 429 as const;
      try {
        const verified = await auth.api.verifyPassword({
          headers: c.req.raw.headers,
          body: { password: password },
        });
        if (!verified.status) return 403 as const;
      } catch (error) {
        if (error instanceof APIError && error.status === "BAD_REQUEST")
          return 403 as const;
        if (error instanceof APIError && error.status === "UNAUTHORIZED")
          return 401 as const;
        throw error;
      }
      return null;
    }
    if (root && c.req.method === "GET")
      return c.json(await readAccountVault(c.env.KEYORA_DB, account.accountId));
    if (request) {
      const id = z.string().uuid().safeParse(request[1]);
      if (!id.success) return fail(400);
      const result = await readCommittedRequest(
        c.env.KEYORA_DB,
        account.accountId,
        id.data,
      );
      return result ? c.json(result) : fail(404);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return fail(400);
    }
    if (deletion) {
      const input = deleteAccountSchema.safeParse(body);
      if (!input.success) return fail(400);
      const rejection = await reauthenticate(
        "delete-account",
        input.data.accountPassword,
      );
      if (rejection) return fail(rejection);
      const accepted = await requestAccountDeletion(c.env.KEYORA_DB, {
        ...account,
        expectedVault: input.data.expectedVault,
      });
      if (!accepted) return fail(409);
      await cleanDeletedAccount(c.env.KEYORA_DB, account.accountId).catch(
        () => {},
      );
      scheduleBackground(backgroundContext(c), () =>
        sendSecurityAlertEmail(c.env, {
          to: account.email,
          event: "account_deleted",
          occurredAt: new Date(),
          clientKind: isMobileClientRequest(c.req.raw.headers)
            ? "mobile"
            : "web",
          appOrigin: c.env.AUTH_ORIGIN,
        }),
      );
      return c.json({ status: "deleted" });
    }
    if (keys) {
      const input = z
        .strictObject({
          accountPassword: z.string().min(1).max(128),
          command: rotateVaultKeysSchema,
        })
        .safeParse(body);
      if (!input.success) return fail(400);
      const rejection = await reauthenticate(
        "vault-keys",
        input.data.accountPassword,
      );
      if (rejection) return fail(rejection);
      const result = await rotateVaultKeys(
        c.env.KEYORA_DB,
        account.accountId,
        account.sessionId,
        input.data.command,
      );
      scheduleBackground(backgroundContext(c), () =>
        sendSecurityAlertEmail(c.env, {
          to: account.email,
          event: "vault_keys_rotated",
          occurredAt: new Date(),
          clientKind: isMobileClientRequest(c.req.raw.headers)
            ? "mobile"
            : "web",
          appOrigin: c.env.AUTH_ORIGIN,
        }),
      );
      return c.json(result);
    }
    if (restoreStart) {
      const parsed = restoreStartSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      const { generationId } = parsed.data;
      return c.json(
        await createRestoreGeneration(
          c.env.KEYORA_DB,
          account.accountId,
          generationId,
          Date.now(),
          true,
        ),
        201,
      );
    }
    if (restore) {
      const generation = generationIdSchema.safeParse(restore[1]);
      if (!generation.success) return fail(400);
      const generationId = generation.data;
      if (restore[2] === "chunks") {
        const parsed = restoreChunkSchema.safeParse(body);
        if (!parsed.success) return fail(400);
        const { chunkId, expectedStagingRevision, objects, trash } =
          parsed.data;
        return c.json(
          await uploadRestoreChunk(
            c.env.KEYORA_DB,
            account.accountId,
            generationId,
            chunkId,
            expectedStagingRevision,
            objects,
            trash,
          ),
        );
      }
      if (restore[2] === "freeze") {
        if (!z.strictObject({}).safeParse(body).success) return fail(400);
        return c.json(
          await freezeRestoreGeneration(
            c.env.KEYORA_DB,
            account.accountId,
            generationId,
          ),
        );
      }
      const parsed = restoreCommitSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      return c.json(
        await commitRestoreGeneration(c.env.KEYORA_DB, account.accountId, {
          ...parsed.data,
          generationId,
        }),
      );
    }
    if (root) {
      const parsed = createVaultSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      return c.json(
        await createAccountVault(
          c.env.KEYORA_DB,
          account.accountId,
          parsed.data,
        ),
        201,
      );
    }
    if (batch) {
      const parsed = objectBatchSchema.safeParse(body);
      if (!parsed.success) return fail(400);
      return c.json(
        await commitObjectBatch(
          c.env.KEYORA_DB,
          account.accountId,
          parsed.data,
        ),
      );
    }
    const parsed = objectMutationSchema.safeParse(body);
    if (!parsed.success) return fail(400);
    return c.json(
      await commitProductionObjectMutation(
        c.env.KEYORA_DB,
        account.accountId,
        parsed.data,
      ),
    );
  } catch (error) {
    if (restore && error instanceof TypeError) return fail(400);
    if (error instanceof VaultCapacityError)
      return c.json(
        {
          error: {
            code: "VAULT_CAPACITY",
            message: "密码库达到容量上限，请减少记录或内容后重试",
          },
        },
        413,
      );
    if (
      error instanceof VaultConflictError ||
      error instanceof RequestIdReuseError ||
      error instanceof RestoreStateError
    )
      return fail(409);
    return fail(503);
  }
});
