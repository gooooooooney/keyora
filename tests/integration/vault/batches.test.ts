import {
  createExecutionContext,
  env,
  waitOnExecutionContext,
} from "cloudflare:test";
import type {
  D1Database,
  D1PreparedStatement,
} from "@cloudflare/workers-types";
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import migration from "../../../migrations/0001_p03.sql?raw";
import authMigration from "../../../migrations/0002_p04.sql?raw";
import passwordMigration from "../../../migrations/0003_p04_password.sql?raw";
import vaultMigration from "../../../migrations/0004_p05_vault.sql?raw";
import syncMigration from "../../../migrations/0005_p05_sync.sql?raw";
import deletionMigration from "../../../migrations/0006_p06_account_deletion.sql?raw";
import {
  accountVaultSchema,
  batchResultSchema,
  createVaultSchema,
  type ObjectBatch,
  type ObjectBatchChange,
  objectBatchSchema,
  VAULT_LIMITS,
} from "../../../src/contracts/vault";
import { decodeUtf8, encodeUtf8 } from "../../../src/core/crypto/encoding";
import {
  accountIdSchema,
  objectIdSchema,
} from "../../../src/core/crypto/protocol";
import { decryptObject, encryptObject } from "../../../src/core/crypto/vault";
import { RETENTION_MS } from "../../../src/core/domain/vault";
import { accountStatements } from "../../../src/worker/auth/provision";
import { commitObjectBatch } from "../../../src/worker/db/batches";
import { purgeExpiredTrash } from "../../../src/worker/db/purge";
import app from "../../../src/worker/index";
import { captureOutgoingEmails } from "../helpers/email-otp";
import fixtures from "./fixtures/encrypted-vaults.json" with { type: "json" };

const base = "https://keyora.test";
const email = "batch-root@example.com";
const password = "fictional-batch-login-password";
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  AUTH_SECRET: "fictional-batch-auth-secret-not-for-production",
  AUTH_ORIGIN: base,
};
const root = "/api/v1/vault";
const creation = createVaultSchema.parse(fixtures.command);
const secondCreation = createVaultSchema.parse(fixtures.otherCommand);
const key = Uint8Array.from(fixtures.vaultKeyHex.match(/../g) ?? [], (part) =>
  Number.parseInt(part, 16),
);
let seed: Awaited<ReturnType<typeof accountStatements>>;
let accountId: ReturnType<typeof accountIdSchema.parse>;
let cookie = "";

function request(
  path = root,
  body?: unknown,
  otherCookie = cookie,
  headers: Record<string, string> = {},
) {
  return app.request(
    `${base}${path}`,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin: base,
        "content-type": "application/json",
        cookie: otherCookie,
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    bindings,
  );
}
async function login(address = email, passphrase = password) {
  const response = await request(
    "/api/v1/auth/sign-in/email",
    { email: address, password: passphrase },
    "",
  );
  expect(response.status, await response.clone().text()).toBe(200);
  return response.headers.get("set-cookie")?.split(";")[0] ?? "";
}
const emailBindings = {
  ...bindings,
  RESEND_API_KEY: "fictional-resend-api-key-for-integration-tests",
};
/** 通过邮箱验证码为受邀成员登录，返回 Web 会话 Cookie。 */
async function signInWithOtpCookie(address: string) {
  const outbox = captureOutgoingEmails();
  try {
    const send = await app.request(
      `${base}/api/v1/auth/email-otp/send-verification-otp`,
      {
        method: "POST",
        headers: {
          origin: base,
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: address, type: "sign-in" }),
      },
      emailBindings,
    );
    expect(send.status, await send.clone().text()).toBe(200);
    const otp = await outbox.otpForEventually(address);
    const signIn = await app.request(
      `${base}/api/v1/auth/sign-in/email-otp`,
      {
        method: "POST",
        headers: {
          origin: base,
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: address, otp }),
      },
      emailBindings,
    );
    expect(signIn.status, await signIn.clone().text()).toBe(200);
    return signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
  } finally {
    outbox.restore();
  }
}
async function read(otherCookie = cookie) {
  const response = await request(root, undefined, otherCookie);
  expect(response.status, await response.clone().text()).toBe(200);
  return accountVaultSchema.parse(await response.json());
}
function batch(changes: ObjectBatchChange[], revision = 0): ObjectBatch {
  return objectBatchSchema.parse({
    requestId: crypto.randomUUID(),
    vaultId: creation.vaultId,
    generationId: creation.generationId,
    expectedVaultRevision: revision,
    expectedKeyRevision: 1,
    changes,
  });
}
function opaque(
  id: string,
  revision = 1,
  kind: "record" | "folder" = "record",
  size = 22,
) {
  return {
    version: 1 as const,
    cipher: "AES-256-GCM" as const,
    vaultId: creation.vaultId,
    generationId: creation.generationId,
    objectId: objectIdSchema.parse(id),
    kind,
    revision,
    nonce: "AAAAAAAAAAAAAAAA",
    ciphertext: "A".repeat(size),
  };
}
function put(
  id: string,
  revision = 1,
  deletedAt: number | null = null,
  kind: "record" | "folder" = "record",
  size = 22,
): ObjectBatchChange {
  return {
    kind: "put",
    expectedObjectRevision: revision === 1 ? null : revision - 1,
    object: opaque(id, revision, kind, size),
    deletedAt,
  };
}
function remove(
  id: string,
  revision = 1,
  kind: "record" | "folder" = "record",
): ObjectBatchChange {
  return {
    kind: "delete",
    objectId: objectIdSchema.parse(id),
    objectKind: kind,
    expectedObjectRevision: revision,
  };
}
async function submit(command: ObjectBatch) {
  const response = await request(`${root}/batches`, command);
  expect(response.status, await response.clone().text()).toBe(200);
  return batchResultSchema.parse(await response.json());
}
async function state() {
  return Promise.all(
    ["vaults", "vault_objects", "mutation_receipts", "transaction_guards"].map(
      async (table) => ({
        table,
        rows: (
          await env.KEYORA_DB.prepare(`SELECT * FROM ${table}`).all()
        ).results
          .map((row) => JSON.stringify(row))
          .sort(),
      }),
    ),
  );
}
function instrument(
  transform: (
    statements: D1PreparedStatement[],
  ) => D1PreparedStatement[] | Promise<D1PreparedStatement[]>,
): D1Database {
  return new Proxy(env.KEYORA_DB, {
    get(target, property) {
      if (property === "batch")
        return async (statements: D1PreparedStatement[]) =>
          target.batch(await transform(statements));
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

beforeAll(async () => {
  await import("../../../src/worker/auth/service");
  await import("../../../src/worker/vault/routes");
  for (const sql of [
    migration,
    authMigration,
    passwordMigration,
    vaultMigration,
    syncMigration,
    deletionMigration,
  ]
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await env.KEYORA_DB.prepare(sql).run();
  seed = await accountStatements({
    email,
    password,
    authority: { kind: "bootstrap" },
  });
  const userInsert = seed[0];
  if (!userInsert) throw new Error("Expected account fixture.");
  accountId = accountIdSchema.parse(userInsert.params[0]);
});
beforeEach(async () => {
  for (const table of [
    "restore_chunks",
    "vault_key_envelopes",
    "vault_objects",
    "vaults",
    "generations",
    "mutation_receipts",
    "transaction_guards",
    "auth_access",
    "auth_session",
    "auth_account",
    "auth_user",
    "auth_verification",
    "auth_limits",
    "invites",
  ])
    await env.KEYORA_DB.prepare(`DELETE FROM ${table}`).run();
  await env.KEYORA_DB.batch(
    seed.map((statement) =>
      env.KEYORA_DB.prepare(statement.sql).bind(...statement.params),
    ),
  );
  cookie = await login();
  expect((await request(root, creation)).status).toBe(201);
});
afterEach(async () => {
  await env.KEYORA_DB.exec("DROP TRIGGER IF EXISTS reject_batch;");
});

it("commits a 1000-record folder transfer and folder deletion atomically with real ciphertext", async () => {
  const folderId = objectIdSchema.parse("folder-a");
  const folder = await encryptObject({
    vaultKey: key,
    vaultId: creation.vaultId,
    generationId: creation.generationId,
    objectId: folderId,
    kind: "folder",
    revision: 1,
    plaintext: encodeUtf8(
      JSON.stringify({ id: folderId, name: "fictional folder" }),
    ),
  });
  const records = await Promise.all(
    Array.from({ length: 1000 }, async (_, index) => {
      const id = objectIdSchema.parse(`record-${index}`);
      return encryptObject({
        vaultKey: key,
        vaultId: creation.vaultId,
        generationId: creation.generationId,
        objectId: id,
        kind: "record",
        revision: 1,
        plaintext: encodeUtf8(
          JSON.stringify({
            id,
            folderId,
            revision: 1,
            password: "fictional-folder-password",
          }),
        ),
      });
    }),
  );
  const initial: ObjectBatchChange[] = [
    {
      kind: "put",
      expectedObjectRevision: null,
      object: folder,
      deletedAt: null,
    },
    ...records.map((object) => ({
      kind: "put" as const,
      expectedObjectRevision: null,
      object,
      deletedAt: null,
    })),
  ];
  await submit(batch(initial));
  const updates = await Promise.all(
    records.map(async (object) => ({
      kind: "put" as const,
      expectedObjectRevision: 1,
      object: await encryptObject({
        vaultKey: key,
        vaultId: creation.vaultId,
        generationId: creation.generationId,
        objectId: object.objectId,
        kind: "record",
        revision: 2,
        plaintext: encodeUtf8(
          JSON.stringify({
            id: object.objectId,
            folderId: null,
            revision: 2,
            password: "fictional-folder-password",
          }),
        ),
      }),
      deletedAt: null,
    })),
  );
  const pending = batch([...updates, remove(folderId, 1, "folder")], 1);
  expect(await submit(pending)).toMatchObject({
    vaultRevision: 2,
    changedCount: 1001,
  });
  const current = await read();
  expect(current.objects).toHaveLength(1000);
  expect(
    current.objects.every(
      (object) => object.kind === "record" && object.revision === 2,
    ),
  ).toBe(true);
  const plaintexts = await Promise.all(
    current.objects.map(async (object) =>
      JSON.parse(decodeUtf8(await decryptObject(key, object))),
    ),
  );
  expect(plaintexts).toHaveLength(1000);
  for (const [index, plaintext] of plaintexts.entries())
    expect(plaintext).toEqual({
      id: current.objects[index].objectId,
      folderId: null,
      revision: 2,
      password: "fictional-folder-password",
    });
  expect(JSON.stringify(await state())).not.toContain(
    "fictional-folder-password",
  );
});

it("returns stable receipts for reordered identical concurrent retries and rejects cross-operation ID reuse", async () => {
  const command = batch([put("a"), put("b")]);
  const outcomes = await Promise.all([
    submit(command),
    submit({ ...command, changes: [...command.changes].reverse() }),
  ]);
  expect(outcomes[1]).toEqual(outcomes[0]);
  await submit(batch([put("a", 2)], 1));
  expect(await submit(command)).toEqual(outcomes[0]);
  expect(
    await (await request(`${root}/requests/${command.requestId}`)).json(),
  ).toEqual(outcomes[0]);
  expect(
    (
      await request(`${root}/batches`, {
        ...command,
        changes: command.changes.map((change) =>
          change.kind === "put" ? { ...change, deletedAt: Date.now() } : change,
        ),
      })
    ).status,
  ).toBe(409);
  expect((await read()).trash).toEqual([]);
  expect(
    (
      await request(`${root}/batches`, {
        ...command,
        changes: [put("changed")],
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(`${root}/batches`, {
        ...batch([put("c")], 2),
        requestId: creation.requestId,
      })
    ).status,
  ).toBe(409);
  const legacy = {
    requestId: crypto.randomUUID(),
    expectedVaultRevision: 2,
    expectedKeyRevision: 1,
    expectedObjectRevision: null,
    object: opaque("legacy"),
  };
  expect((await request(`${root}/mutations`, legacy)).status).toBe(200);
  expect(
    (
      await request(`${root}/batches`, {
        ...batch([put("d")], 3),
        requestId: legacy.requestId,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(`${root}/mutations`, {
        ...legacy,
        requestId: command.requestId,
      })
    ).status,
  ).toBe(409);
  expect((await read()).vaultRevision).toBe(3);
});

it("accepts one concurrent old-version edit and leaves a stale multi-object delete unchanged", async () => {
  await submit(batch([put("a"), put("b"), put("folder", 1, null, "folder")]));
  const deleteFolder = batch(
    [put("a", 2), put("b", 2), remove("folder", 1, "folder")],
    1,
  );
  const edit = batch([put("a", 2)], 1);
  const outcomes = await Promise.all([
    request(`${root}/batches`, deleteFolder),
    request(`${root}/batches`, edit),
  ]);
  expect(outcomes.map((response) => response.status).sort()).toEqual([
    200, 409,
  ]);
  const current = await read();
  expect(current.vaultRevision).toBe(2);
  const folder = current.objects.find((object) => object.objectId === "folder");
  if (folder) {
    expect(
      current.objects.find((object) => object.objectId === "b")?.revision,
    ).toBe(1);
    expect((await request(`${root}/batches`, deleteFolder)).status).toBe(409);
  } else
    expect(current.objects.every((object) => object.revision === 2)).toBe(true);
});

it("rolls back every SQL boundary of a multi-chunk batch and permits the exact retry", async () => {
  const pending = batch(
    Array.from({ length: 24 }, (_, index) =>
      put(`chunk-${index}`, 1, null, "record", 64 * 1024),
    ),
  );
  let count = 0;
  const countDb = instrument((statements) => {
    count = statements.length;
    return [
      env.KEYORA_DB.prepare(
        "INSERT INTO transaction_guards(guard_id,passed) VALUES (?,0)",
      ).bind(crypto.randomUUID()),
      ...statements,
    ];
  });
  await expect(
    commitObjectBatch(countDb, accountId, pending),
  ).rejects.toThrow();
  expect(count).toBeGreaterThan(10);
  const before = await state();
  for (let index = 0; index <= count; index++) {
    let injected = false;
    const failing = instrument((statements) => {
      injected = true;
      expect(statements).toHaveLength(count);
      const fail = env.KEYORA_DB.prepare(
        "INSERT INTO transaction_guards(guard_id,passed) VALUES (?,0)",
      ).bind(crypto.randomUUID());
      return [...statements.slice(0, index), fail, ...statements.slice(index)];
    });
    await expect(
      commitObjectBatch(failing, accountId, pending),
    ).rejects.toThrow();
    expect(injected).toBe(true);
    expect(await state()).toEqual(before);
  }
  await submit(pending);
  expect((await read()).objects).toHaveLength(24);
});

it("rejects per-object stale revisions, kind changes and missing deletes without a partial write", async () => {
  await submit(batch([put("a"), put("folder", 1, null, "folder")]));
  const before = await state();
  for (const changes of [
    [put("a", 3), put("b")],
    [put("a", 2, null, "folder")],
    [remove("absent"), put("b")],
    [remove("folder", 1, "record")],
  ]) {
    expect((await request(`${root}/batches`, batch(changes, 1))).status).toBe(
      409,
    );
    expect(await state()).toEqual(before);
  }
});

it("rejects duplicate targets, foreign identities and invalid trash metadata before writing", async () => {
  const command = batch([put("a")]);
  const invalid = [
    { ...command, accountId: crypto.randomUUID() },
    { ...command, expectedVaultRevision: Number.MAX_SAFE_INTEGER },
    { ...command, changes: [put("a"), put("a")] },
    { ...command, changes: [{ ...put("a"), plaintext: "fictional-secret" }] },
    { ...command, changes: [put("folder", 1, 1, "folder")] },
    { ...command, changes: [put("a", 1, -1)] },
    { ...command, changes: [put("a", 1, Number.MAX_SAFE_INTEGER)] },
    {
      ...command,
      changes: [
        {
          kind: "put",
          expectedObjectRevision: null,
          object: { ...opaque("a"), vaultId: secondCreation.vaultId },
          deletedAt: null,
        },
      ],
    },
  ];
  for (const body of invalid)
    expect((await request(`${root}/batches`, body)).status).toBe(400);
  expect((await read()).objects).toEqual([]);
});

it("isolates batch deletion, ciphertext and receipts between real member and administrator sessions", async () => {
  await submit(batch([put("private")]));
  const invitation = await request("/api/v1/auth/admin/invite", {
    email: "batch-member@example.com",
  });
  expect(invitation.status).toBe(201);
  const member = (await invitation.json()) as { email: string };
  const memberCookie = await signInWithOtpCookie(member.email);
  expect((await request(root, secondCreation, memberCookie)).status).toBe(201);
  expect(
    (
      await request(
        `${root}/batches`,
        batch([remove("private")], 1),
        memberCookie,
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await request(
        `${root}/requests/${creation.requestId}`,
        undefined,
        memberCookie,
      )
    ).status,
  ).toBe(404);
  expect(
    (await request(`${root}/batches`, batch([put("a")], 1), "")).status,
  ).toBe(401);
  expect(
    (
      await request(`${root}/batches`, batch([put("a")], 1), cookie, {
        origin: "https://evil.test",
      })
    ).status,
  ).toBe(403);
  expect((await read()).objects).toHaveLength(1);
});

it("enforces per-object and folder capacity on batch and legacy endpoints without consuming request IDs", async () => {
  const pending = batch([
    put("large", 1, null, "record", VAULT_LIMITS.objectCiphertextBytes + 1),
  ]);
  const oversized = await request(`${root}/batches`, pending);
  expect(oversized.status).toBe(413);
  expect(await oversized.json()).toMatchObject({
    error: { code: "VAULT_CAPACITY" },
  });
  const legacy = {
    requestId: crypto.randomUUID(),
    expectedVaultRevision: 0,
    expectedKeyRevision: 1,
    expectedObjectRevision: null,
    object: opaque(
      "legacy",
      1,
      "record",
      VAULT_LIMITS.objectCiphertextBytes + 1,
    ),
  };
  expect((await request(`${root}/mutations`, legacy)).status).toBe(413);
  expect((await request(`${root}/requests/${legacy.requestId}`)).status).toBe(
    404,
  );
  expect(
    (
      await request(
        `${root}/batches`,
        batch(
          Array.from({ length: 201 }, (_, index) =>
            put(`folder-${index}`, 1, null, "folder"),
          ),
        ),
      )
    ).status,
  ).toBe(413);
  await submit({ ...pending, changes: [put("large")] });
  expect((await read()).vaultRevision).toBe(1);
});

it("rejects a batch exceeding total capacity without changing the vault or consuming its request ID", async () => {
  const over = batch(
    Array.from({ length: 64 }, (_, index) =>
      put(
        `large-${index}`,
        1,
        null,
        "record",
        VAULT_LIMITS.objectCiphertextBytes,
      ),
    ),
  );
  expect((await request(`${root}/batches`, over)).status).toBe(413);
  expect((await read()).objects).toEqual([]);
  expect((await request(`${root}/requests/${over.requestId}`)).status).toBe(
    404,
  );
});

it("permits delete-only reduction of an oversized generation before accepting additional records", async () => {
  await env.KEYORA_DB.prepare(
    "INSERT INTO vault_objects(vault_id,generation_id,object_id,kind,object_revision,nonce,ciphertext) SELECT ?,?,'imported-' || value,'record',1,'AAAAAAAAAAAAAAAA',? FROM json_each(?)",
  )
    .bind(
      creation.vaultId,
      creation.generationId,
      "A".repeat(VAULT_LIMITS.objectCiphertextBytes),
      JSON.stringify(Array.from({ length: 65 }, (_, index) => index)),
    )
    .run();
  const capacity = () =>
    env.KEYORA_DB.prepare(
      "SELECT COUNT(*) AS count,SUM(length(ciphertext)+length(nonce)) AS bytes FROM vault_objects WHERE vault_id=? AND generation_id=?",
    )
      .bind(creation.vaultId, creation.generationId)
      .first<{ count: number; bytes: number }>();
  expect(await capacity()).toEqual({
    count: 65,
    bytes: 65 * (VAULT_LIMITS.objectCiphertextBytes + 16),
  });
  await submit(batch([remove("imported-0")]));
  expect((await capacity())?.count).toBe(64);
  const legacy = {
    requestId: crypto.randomUUID(),
    expectedVaultRevision: 1,
    expectedKeyRevision: 1,
    expectedObjectRevision: null,
    object: opaque("new"),
  };
  expect((await request(`${root}/mutations`, legacy)).status).toBe(413);
  await submit(batch([remove("imported-1")], 1));
  expect(
    (
      await request(`${root}/mutations`, {
        ...legacy,
        expectedVaultRevision: 2,
      })
    ).status,
  ).toBe(200);
});

it("rechecks the legacy CAS if another writer changes capacity after its exact-revision preflight", async () => {
  const first = batch([put("a")]);
  const legacy = {
    requestId: crypto.randomUUID(),
    expectedVaultRevision: 0,
    expectedKeyRevision: 1,
    expectedObjectRevision: null,
    object: opaque("b"),
  };
  const outcomes = await Promise.all([
    request(`${root}/batches`, first),
    request(`${root}/mutations`, legacy),
  ]);
  expect(outcomes.map((response) => response.status).sort()).toEqual([
    200, 409,
  ]);
  const accepted = outcomes[1];
  if (accepted.status === 200) {
    await submit(batch([put("later")], 1));
    expect((await request(`${root}/mutations`, legacy)).status).toBe(200);
  } else {
    await submit(batch([put("later")], 1));
    expect((await request(`${root}/batches`, first)).status).toBe(200);
  }
});

it("preserves a legacy trash deadline and returns consistent GC sidecar metadata", async () => {
  const deletedAt = Date.now() - 1000;
  await submit(batch([put("trash", 1, deletedAt)]));
  expect((await read()).trash).toEqual([
    { objectId: "trash", deletedAt, purgeAt: deletedAt + RETENTION_MS },
  ]);
  const update = {
    requestId: crypto.randomUUID(),
    expectedVaultRevision: 1,
    expectedKeyRevision: 1,
    expectedObjectRevision: 1,
    object: opaque("trash", 2),
  };
  expect((await request(`${root}/mutations`, update)).status).toBe(200);
  expect((await read()).trash[0]?.deletedAt).toBe(deletedAt);
  await submit(batch([put("trash", 3, null)], 2));
  expect((await read()).trash).toEqual([]);
});

it("scheduled cleanup removes only due current records, increments once, and is idempotent while clients are locked", async () => {
  const now = Date.now();
  await submit(
    batch([
      put("expired", 1, now - RETENTION_MS - 1000),
      put("future", 1, now),
      put("active"),
    ]),
  );
  await env.KEYORA_DB.prepare(
    "INSERT INTO generations(vault_id,generation_id,state,created_at) VALUES (?,?,'retired',?)",
  )
    .bind(creation.vaultId, secondCreation.generationId, now)
    .run();
  await env.KEYORA_DB.prepare(
    "INSERT INTO vault_objects(vault_id,generation_id,object_id,kind,object_revision,nonce,ciphertext,deleted_at,purge_at) VALUES (?,?,'retired','record',1,'AAAAAAAAAAAAAAAA','AAAAAAAAAAAAAAAAAAAAAA',?,?)",
  )
    .bind(
      creation.vaultId,
      secondCreation.generationId,
      now - RETENTION_MS - 1000,
      now - 1000,
    )
    .run();
  const context = createExecutionContext();
  await app.scheduled(
    { cron: "0 * * * *", scheduledTime: now, noRetry() {} },
    bindings,
    context,
  );
  await waitOnExecutionContext(context);
  const current = await read();
  expect(current.vaultRevision).toBe(2);
  expect(current.objects.map((object) => object.objectId).sort()).toEqual([
    "active",
    "future",
  ]);
  expect(
    (
      await env.KEYORA_DB.prepare(
        "SELECT COUNT(*) AS count FROM vault_objects WHERE generation_id=?",
      )
        .bind(secondCreation.generationId)
        .first<{ count: number }>()
    )?.count,
  ).toBe(1);
  expect(await purgeExpiredTrash(env.KEYORA_DB, now)).toEqual({ removed: 0 });
  expect((await read()).vaultRevision).toBe(2);
});

it("rolls back scheduled deletion and vault revision on a database failure", async () => {
  const now = Date.now();
  await submit(batch([put("expired", 1, now - RETENTION_MS - 1)]));
  const before = await state();
  await env.KEYORA_DB.exec(
    "CREATE TRIGGER reject_batch BEFORE DELETE ON vault_objects BEGIN SELECT RAISE(ABORT,'injected purge failure'); END;",
  );
  await expect(purgeExpiredTrash(env.KEYORA_DB, now)).rejects.toThrow();
  expect(await state()).toEqual(before);
});

it("skips a purge when a concurrent restore has advanced the selected vault revision", async () => {
  const now = Date.now();
  await submit(batch([put("restore-me", 1, now - RETENTION_MS - 1)]));
  let restored = false;
  const raced = instrument(async (statements) => {
    if (!restored) {
      restored = true;
      await submit(batch([put("restore-me", 2, null)], 1));
    }
    return statements;
  });
  expect(await purgeExpiredTrash(raced, now)).toEqual({ removed: 0 });
  const current = await read();
  expect(current.vaultRevision).toBe(2);
  expect(current.objects).toHaveLength(1);
  expect(current.trash).toEqual([]);
});

it("returns newly added records first while keeping folders in creation order", async () => {
  await submit(batch([put("z-oldest")], 0));
  await submit(batch([put("z-folder", 1, null, "folder")], 1));
  await submit(batch([put("a-middle")], 2));
  await submit(batch([put("a-folder", 1, null, "folder")], 3));
  await submit(batch([put("m-newest")], 4));
  await submit(batch([put("z-oldest", 2)], 5));
  const current = await read();
  expect(
    current.objects
      .filter((object) => object.kind === "record")
      .map((object) => object.objectId),
  ).toEqual(["m-newest", "a-middle", "z-oldest"]);
  expect(
    current.objects
      .filter((object) => object.kind === "folder")
      .map((object) => object.objectId),
  ).toEqual(["z-folder", "a-folder"]);
});
