import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import migration from "../../../migrations/0001_p03.sql?raw";
import authMigration from "../../../migrations/0002_p04.sql?raw";
import passwordMigration from "../../../migrations/0003_p04_password.sql?raw";
import vaultMigration from "../../../migrations/0004_p05_vault.sql?raw";
import syncMigration from "../../../migrations/0005_p05_sync.sql?raw";
import deletionMigration from "../../../migrations/0006_p06_account_deletion.sql?raw";
import {
  accountVaultSchema,
  type CreateVault,
  createVaultSchema,
  mutationResultSchema,
  objectMutationSchema,
  vaultCreatedSchema,
} from "../../../src/contracts/vault";
import { decodeUtf8, encodeUtf8 } from "../../../src/core/crypto/encoding";
import { objectIdSchema } from "../../../src/core/crypto/protocol";
import { decryptObject, encryptObject } from "../../../src/core/crypto/vault";
import { accountStatements } from "../../../src/worker/auth/provision";
import app from "../../../src/worker/index";
import { captureOutgoingEmails } from "../helpers/email-otp";
import fixtures from "./fixtures/encrypted-vaults.json" with { type: "json" };

const base = "https://keyora.test";
const rootEmail = "p05-root@example.com";
const loginPassword = "fictional-p05-account-password";
const masterPassword = "fictional-p05-master-secret-marker";
const recoveryPassword = "fictional-p05-recovery-secret-marker";
const recordPassword = "fictional-p05-record-secret-marker";
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  AUTH_SECRET: "fictional-p05-auth-signing-key-not-for-production",
  AUTH_ORIGIN: base,
};
/** 配置了邮件服务的绑定，用于受邀成员验证码登录。 */
const emailBindings = {
  ...bindings,
  RESEND_API_KEY: "fictional-resend-api-key-for-integration-tests",
};
const root = "/api/v1/vault";
let seed: Awaited<ReturnType<typeof accountStatements>>;
let cookie = "";
let command: CreateVault;
let otherCommand: CreateVault;
let vaultKey: Uint8Array;

function request(
  path = root,
  input: {
    method?: string;
    body?: unknown;
    rawBody?: string;
    cookie?: string;
    headers?: Record<string, string>;
    origin?: string;
  } = {},
) {
  const body =
    input.rawBody ??
    (input.body === undefined ? undefined : JSON.stringify(input.body));
  return app.request(
    `${input.origin ?? base}${path}`,
    {
      method: input.method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        origin: base,
        "content-type": "application/json",
        cookie: input.cookie ?? cookie,
        ...input.headers,
      },
      body,
    },
    bindings,
  );
}
async function login(email = rootEmail, password = loginPassword) {
  const response = await request("/api/v1/auth/sign-in/email", {
    body: { email, password },
    cookie: "",
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return response.headers.get("set-cookie")?.split(";")[0] ?? "";
}
async function create(input = command, accountCookie = cookie) {
  const response = await request(root, { body: input, cookie: accountCookie });
  expect(response.status, await response.clone().text()).toBe(201);
  return vaultCreatedSchema.parse(await response.json());
}
async function read(accountCookie = cookie) {
  const response = await request(root, { cookie: accountCookie });
  expect(response.status, await response.clone().text()).toBe(200);
  return accountVaultSchema.nullable().parse(await response.json());
}
async function member() {
  const response = await request("/api/v1/auth/admin/invite", {
    body: { email: "p05-member@example.com" },
  });
  expect(response.status).toBe(201);
  const result = z
    .object({
      email: z.string(),
      emailSent: z.boolean(),
      emailError: z.string().optional(),
    })
    .parse(await response.json());
  return {
    email: result.email,
    cookie: await signInWithOtpCookie(result.email),
  };
}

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
async function mutation(
  input: {
    requestId?: string;
    vaultRevision?: number;
    objectRevision?: number | null;
    content?: string;
  } = {},
) {
  const expectedObjectRevision =
    input.objectRevision === undefined ? null : input.objectRevision;
  return objectMutationSchema.parse({
    requestId: input.requestId ?? crypto.randomUUID(),
    expectedVaultRevision: input.vaultRevision ?? 0,
    expectedKeyRevision: 1,
    expectedObjectRevision,
    object: await encryptObject({
      vaultKey,
      vaultId: command.vaultId,
      generationId: command.generationId,
      objectId: objectIdSchema.parse("p05-record"),
      kind: "record",
      revision: (expectedObjectRevision ?? 0) + 1,
      plaintext: encodeUtf8(input.content ?? recordPassword),
    }),
  });
}
async function businessRows() {
  const tables = [
    "vaults",
    "generations",
    "vault_key_envelopes",
    "vault_objects",
    "mutation_receipts",
  ];
  return Promise.all(
    tables.map(async (table) => ({
      table,
      rows: (await env.KEYORA_DB.prepare(`SELECT * FROM ${table}`).all())
        .results,
    })),
  );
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
    email: rootEmail,
    password: loginPassword,
    authority: { kind: "bootstrap" },
  });
  vaultKey = Uint8Array.from(fixtures.vaultKeyHex.match(/../g) ?? [], (part) =>
    Number.parseInt(part, 16),
  );
  command = createVaultSchema.parse(fixtures.command);
  otherCommand = createVaultSchema.parse(fixtures.otherCommand);
});
beforeEach(async () => {
  for (const table of [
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
});
afterEach(async () => {
  vi.restoreAllMocks();
  await env.KEYORA_DB.exec("DROP TRIGGER IF EXISTS reject_creation;");
});

it("requires a real account session at the production vault root", async () => {
  expect((await request(root, { cookie: "" })).status).toBe(401);
  expect(
    (
      await request(root, {
        cookie: "__Host-keyora-p03=fake",
        headers: { authorization: "Bearer fictional-p03-token" },
      })
    ).status,
  ).toBe(401);
  expect(
    (await request(root, { method: "POST", body: command, cookie: "" })).status,
  ).toBe(401);
  expect(
    (await request(`${root}/mutations`, { body: await mutation(), cookie: "" }))
      .status,
  ).toBe(401);
  expect(
    (await request(`${root}/requests/${command.requestId}`, { cookie: "" }))
      .status,
  ).toBe(401);
});

it("creates a complete empty vault preserving the real encrypted master and recovery envelopes", async () => {
  expect(await read()).toBeNull();
  const result = await create();
  expect(result).toEqual({
    kind: "vault-created",
    requestId: command.requestId,
    vaultId: command.vaultId,
    generationId: command.generationId,
    vaultRevision: 0,
    keyRevision: 1,
  });
  const snapshot = await read();
  expect(snapshot).toEqual({
    vaultId: command.vaultId,
    generationId: command.generationId,
    vaultRevision: 0,
    keyRevision: 1,
    masterEnvelope: command.masterEnvelope,
    recoveryEnvelope: command.recoveryEnvelope,
    objects: [],
    trash: [],
  });
  const response = await request();
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect((await request(`${root}/requests/${command.requestId}`)).status).toBe(
    200,
  );
});

it("returns the original creation receipt for sequential and simultaneous retries", async () => {
  const results = await Promise.all([create(), create()]);
  expect(results[1]).toEqual(results[0]);
  expect(await create()).toEqual(results[0]);
  for (const { table, rows } of await businessRows())
    expect(rows).toHaveLength(table === "vault_objects" ? 0 : 1);
});

it("accepts exactly one of two different concurrent creations and leaves no orphan state", async () => {
  const responses = await Promise.all([
    request(root, { body: command }),
    request(root, { body: otherCommand }),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  const snapshot = await read();
  expect([command.vaultId, otherCommand.vaultId]).toContain(snapshot?.vaultId);
  for (const { table, rows } of await businessRows())
    expect(rows, table).toHaveLength(table === "vault_objects" ? 0 : 1);
});

it.each(["mutation_receipts", "generations", "vaults", "vault_key_envelopes"])(
  "rolls all creation state back when %s insertion fails, then permits the original retry",
  async (table) => {
    await env.KEYORA_DB.exec(
      `CREATE TRIGGER reject_creation BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'fictional insertion failure'); END;`,
    );
    const response = await request(root, { body: command });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("fictional insertion failure");
    for (const state of await businessRows())
      expect(state.rows, state.table).toEqual([]);
    await env.KEYORA_DB.exec("DROP TRIGGER reject_creation;");
    expect(await create()).toMatchObject({ vaultId: command.vaultId });
  },
);

it("keeps ciphertext, snapshot revisions and original receipts correct after mutation and retry", async () => {
  const created = await create();
  const pending = await mutation();
  const response = await request(`${root}/mutations`, { body: pending });
  expect(response.status).toBe(200);
  const saved = mutationResultSchema.parse(await response.json());
  expect(saved).toEqual({
    requestId: pending.requestId,
    generationId: command.generationId,
    vaultRevision: 1,
    objectRevision: 1,
  });
  expect(
    await (await request(`${root}/requests/${pending.requestId}`)).json(),
  ).toEqual(saved);
  expect(
    await (await request(`${root}/mutations`, { body: pending })).json(),
  ).toEqual(saved);
  expect(await create()).toEqual(created);
  expect(
    await (await request(`${root}/requests/${created.requestId}`)).json(),
  ).toEqual(created);
  const snapshot = await read();
  expect(snapshot?.vaultRevision).toBe(1);
  expect(snapshot?.objects).toHaveLength(1);
  const encrypted = snapshot?.objects[0];
  if (!encrypted) throw new Error("Expected the persisted encrypted record.");
  expect(decodeUtf8(await decryptObject(vaultKey, encrypted))).toBe(
    recordPassword,
  );
  const persisted = JSON.stringify(await businessRows());
  const outbound = JSON.stringify([command, pending]);
  for (const plaintext of [masterPassword, recoveryPassword, recordPassword]) {
    expect(persisted).not.toContain(plaintext);
    expect(outbound).not.toContain(plaintext);
    expect(JSON.stringify(snapshot)).not.toContain(plaintext);
  }
});

it("allows only one same-version writer and returns one coherent revision in concurrent reads", async () => {
  await create();
  const first = await mutation();
  const second = await mutation({ content: "second-fictional-secret" });
  const results = await Promise.all([
    request(`${root}/mutations`, { body: first }),
    request(`${root}/mutations`, { body: second }),
    ...Array.from({ length: 8 }, () => request()),
  ]);
  expect(
    results
      .slice(0, 2)
      .map((r) => r.status)
      .sort(),
  ).toEqual([200, 409]);
  for (const response of results.slice(2)) {
    expect(response.status).toBe(200);
    const snapshot = accountVaultSchema.parse(await response.json());
    expect(snapshot.objects).toHaveLength(snapshot.vaultRevision);
    expect(snapshot.masterEnvelope.keyRevision).toBe(snapshot.keyRevision);
  }
  expect((await read())?.vaultRevision).toBe(1);
});

it("rejects changed creation payloads, replacing an existing vault, and cross-operation request ID reuse", async () => {
  await create();
  expect(
    (
      await request(root, {
        body: { ...command, generationId: crypto.randomUUID() },
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(root, {
        body: { ...command, requestId: crypto.randomUUID() },
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(`${root}/mutations`, {
        body: await mutation({ requestId: command.requestId }),
      })
    ).status,
  ).toBe(409);
  const pending = await mutation();
  expect((await request(`${root}/mutations`, { body: pending })).status).toBe(
    200,
  );
  expect(
    (
      await request(root, {
        body: { ...command, requestId: pending.requestId },
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(`${root}/mutations`, {
        body: {
          ...pending,
          object: { ...pending.object, ciphertext: "BBBBBBBBBBBBBBBBBBBBBB" },
        },
      })
    ).status,
  ).toBe(409);
  expect((await read())?.vaultRevision).toBe(1);
});

it("isolates members and administrators for snapshots, ciphertext writes and receipt lookups", async () => {
  const other = await member();
  await create(command, other.cookie);
  const memberSnapshot = await read(other.cookie);
  expect(memberSnapshot?.vaultId).toBe(command.vaultId);
  expect(await read()).toBeNull();
  expect((await request(`${root}/requests/${command.requestId}`)).status).toBe(
    404,
  );
  expect(
    (await request(`${root}/mutations`, { body: await mutation() })).status,
  ).toBe(409);
  await create(otherCommand);
  expect((await read())?.vaultId).toBe(otherCommand.vaultId);
  expect((await read(other.cookie))?.vaultId).toBe(command.vaultId);
  const memberWrite = await mutation();
  expect(
    (
      await request(`${root}/mutations`, {
        body: memberWrite,
        cookie: other.cookie,
      })
    ).status,
  ).toBe(200);
  expect(
    (await request(`${root}/requests/${memberWrite.requestId}`)).status,
  ).toBe(404);
  expect(
    (
      await request(`${root}/mutations`, {
        body: { ...memberWrite, requestId: crypto.randomUUID() },
      })
    ).status,
  ).toBe(409);
  expect((await read())?.objects).toEqual([]);
  expect((await read(other.cookie))?.objects).toHaveLength(1);
});

it("does not reveal another account's vault when client identifiers collide", async () => {
  const other = await member();
  await create(command, other.cookie);
  expect((await request(root, { body: command })).status).toBe(409);
  expect(await read()).toBeNull();
  expect((await read(other.cookie))?.vaultId).toBe(command.vaultId);
  for (const { table, rows } of await businessRows())
    expect(rows, table).toHaveLength(table === "vault_objects" ? 0 : 1);
});

it.each(["revoked", "disabled-invite", "missing-role"])(
  "rejects every vault operation for a %s session",
  async (state) => {
    await create();
    if (state === "revoked") {
      expect(
        (await request("/api/v1/auth/revoke-sessions", { body: {} })).status,
      ).toBe(200);
    } else if (state === "disabled-invite") {
      await env.KEYORA_DB.prepare("UPDATE invites SET active=0 WHERE email=?")
        .bind(rootEmail)
        .run();
    } else {
      await env.KEYORA_DB.prepare("DELETE FROM auth_access").run();
    }
    expect((await request()).status).toBe(401);
    expect((await request(root, { body: command })).status).toBe(401);
    expect(
      (await request(`${root}/mutations`, { body: await mutation() })).status,
    ).toBe(401);
    expect(
      (await request(`${root}/requests/${command.requestId}`)).status,
    ).toBe(401);
  },
);

it("rejects untrusted origins, cross-site writes, unknown methods and malformed JSON without writing", async () => {
  expect((await request(root, { origin: "https://wrong.test" })).status).toBe(
    403,
  );
  expect(
    (
      await request(root, {
        body: command,
        headers: { origin: "https://evil.test" },
      })
    ).status,
  ).toBe(403);
  expect(
    (await request(root, { body: command, headers: { origin: "" } })).status,
  ).toBe(403);
  expect(
    (
      await request(root, {
        body: command,
        headers: { "sec-fetch-site": "cross-site" },
      })
    ).status,
  ).toBe(403);
  expect((await request(root, { method: "PUT", body: command })).status).toBe(
    404,
  );
  expect((await request(`${root}/missing`)).status).toBe(404);
  expect((await request(root, { rawBody: "{" })).status).toBe(400);
  expect((await request(`${root}/requests/not-a-uuid`)).status).toBe(400);
  for (const state of await businessRows()) expect(state.rows).toEqual([]);
});

it("rejects plaintext fields and invalid envelope identity, purpose, key revision or encoding", async () => {
  const invalid = [
    { ...command, accountId: crypto.randomUUID() },
    { ...command, masterPassword },
    { ...command, recoveryKey: recoveryPassword },
    {
      ...command,
      masterEnvelope: {
        ...command.masterEnvelope,
        vaultId: otherCommand.vaultId,
      },
    },
    {
      ...command,
      recoveryEnvelope: { ...command.recoveryEnvelope, keyRevision: 2 },
    },
    {
      ...command,
      recoveryEnvelope: { ...command.recoveryEnvelope, purpose: "master" },
    },
    { ...command, masterEnvelope: { ...command.masterEnvelope, version: 2 } },
    {
      ...command,
      masterEnvelope: { ...command.masterEnvelope, ciphertext: "A".repeat(63) },
    },
    {
      ...command,
      masterEnvelope: { ...command.masterEnvelope, ciphertext: "!".repeat(64) },
    },
    {
      ...command,
      masterEnvelope: { ...command.masterEnvelope, salt: `${"A".repeat(21)}B` },
    },
    {
      ...command,
      masterEnvelope: { ...command.masterEnvelope, nonce: "!".repeat(16) },
    },
  ];
  for (const body of invalid)
    expect((await request(root, { body })).status).toBe(400);
  expect(
    (
      await request(`${root}/mutations`, {
        body: { ...(await mutation()), plaintext: recordPassword },
      })
    ).status,
  ).toBe(400);
  for (const state of await businessRows()) expect(state.rows).toEqual([]);
});

it("enforces initialization and mutation body caps without persisting partial data", async () => {
  expect(
    (
      await request(root, {
        body: { ...command, padding: "x".repeat(16 * 1024) },
      })
    ).status,
  ).toBe(413);
  expect(
    (
      await request(`${root}/mutations`, {
        body: { padding: "x".repeat(256 * 1024) },
      })
    ).status,
  ).toBe(413);
  for (const state of await businessRows()) expect(state.rows).toEqual([]);
});

it.each(["missing", "malformed", "wrong-revision"])(
  "fails closed for %s stored envelopes instead of presenting a new-user vault",
  async (state) => {
    await create();
    if (state === "missing")
      await env.KEYORA_DB.prepare("DELETE FROM vault_key_envelopes").run();
    else if (state === "malformed")
      await env.KEYORA_DB.prepare(
        "UPDATE vault_key_envelopes SET master_envelope='{' ",
      ).run();
    else await env.KEYORA_DB.prepare("UPDATE vaults SET key_revision=2").run();
    const response = await request();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: { code: "VAULT_503", message: "密码库服务暂不可用" },
    });
  },
);

it("fails closed for malformed, unsupported and misidentified stored receipts", async () => {
  await create();
  for (const response of [
    "{",
    JSON.stringify({
      requestId: command.requestId,
      generationId: command.generationId,
      vaultRevision: 1,
    }),
    JSON.stringify({ ...(await create()), requestId: crypto.randomUUID() }),
  ]) {
    await env.KEYORA_DB.prepare("UPDATE mutation_receipts SET response_json=?")
      .bind(response)
      .run();
    expect(
      (await request(`${root}/requests/${command.requestId}`)).status,
    ).toBe(503);
  }
  expect(
    (await request(`${root}/requests/${crypto.randomUUID()}`)).status,
  ).toBe(404);
});

it("emits no application logs containing submitted secrets or stored ciphertext", async () => {
  const log = vi.spyOn(console, "log");
  const warn = vi.spyOn(console, "warn");
  const error = vi.spyOn(console, "error");
  await create();
  const pending = await mutation();
  expect((await request(`${root}/mutations`, { body: pending })).status).toBe(
    200,
  );
  await read();
  const output = JSON.stringify([
    ...log.mock.calls,
    ...warn.mock.calls,
    ...error.mock.calls,
  ]);
  for (const marker of [
    masterPassword,
    recoveryPassword,
    recordPassword,
    command.masterEnvelope.ciphertext,
    pending.object.ciphertext,
  ])
    expect(output).not.toContain(marker);
});
