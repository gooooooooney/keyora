import { env } from "cloudflare:test";
import type {
  D1Database,
  D1PreparedStatement,
} from "@cloudflare/workers-types";
import { beforeAll, expect, it } from "vitest";
import migration from "../../../migrations/0001_p03.sql?raw";
import {
  accountIdSchema,
  generationIdSchema,
  vaultIdSchema,
} from "../../../src/core/crypto/protocol";
import {
  commitObjectMutation,
  VaultConflictError,
} from "../../../src/worker/db/mutations";
import {
  commitRestoreGeneration,
  createRestoreGeneration,
  freezeRestoreGeneration,
  uploadRestoreChunk,
} from "../../../src/worker/db/restore";
import { readVaultSnapshot } from "../../../src/worker/db/snapshot";

beforeAll(async () => {
  for (const sql of migration
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await env.KEYORA_DB.prepare(sql).run();
});

function instrument(
  transform: (statements: D1PreparedStatement[]) => D1PreparedStatement[],
): D1Database {
  return new Proxy(env.KEYORA_DB, {
    get(target, property) {
      if (property === "batch")
        return (statements: D1PreparedStatement[]) =>
          target.batch(transform(statements));
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

async function state() {
  return Promise.all(
    [
      "vaults",
      "generations",
      "vault_objects",
      "mutation_receipts",
      "restore_chunks",
      "transaction_guards",
      "one_time_credentials",
    ].map(async (table) => {
      const result = await env.KEYORA_DB.prepare(
        `SELECT * FROM ${table}`,
      ).all();
      return {
        table,
        rows: result.results.map((row) => JSON.stringify(row)).sort(),
      };
    }),
  );
}

async function vault() {
  const accountId = accountIdSchema.parse(crypto.randomUUID());
  const vaultId = vaultIdSchema.parse(crypto.randomUUID());
  const generationId = generationIdSchema.parse(crypto.randomUUID());
  await env.KEYORA_DB.batch([
    env.KEYORA_DB.prepare(
      "INSERT INTO generations (vault_id, generation_id, state, created_at) VALUES (?, ?, 'current', 1)",
    ).bind(vaultId, generationId),
    env.KEYORA_DB.prepare(
      "INSERT INTO vaults (account_id, vault_id, active_generation_id, vault_revision, key_revision) VALUES (?, ?, ?, 0, 1)",
    ).bind(accountId, vaultId, generationId),
  ]);
  return { accountId, vaultId, generationId };
}

function object(
  subject: Awaited<ReturnType<typeof vault>>,
  generationId = subject.generationId,
) {
  return {
    version: 1,
    cipher: "AES-256-GCM",
    vaultId: subject.vaultId,
    generationId,
    objectId: "fixture",
    kind: "record",
    revision: 1,
    nonce: "AAAAAAAAAAAAAAAA",
    ciphertext: "AAAAAAAAAAAAAAAAAAAAAA",
  };
}

async function everyBoundary(
  count: number,
  operation: (db: D1Database) => Promise<unknown>,
) {
  expect(count).toBeGreaterThan(0);
  const before = await state();
  for (let index = 0; index <= count; index++) {
    let injected = false;
    const db = instrument((statements) => {
      injected = true;
      expect(statements).toHaveLength(count);
      const fail = env.KEYORA_DB.prepare(
        "INSERT INTO transaction_guards (guard_id, passed) VALUES (?, 0)",
      ).bind(crypto.randomUUID());
      return [...statements.slice(0, index), fail, ...statements.slice(index)];
    });
    await expect(operation(db)).rejects.toThrow();
    expect(injected).toBe(true);
    expect(await state()).toEqual(before);
  }
}

it("rolls back object data, versions and receipts at every mutation batch boundary", async () => {
  for (const expectedObjectRevision of [null, 1]) {
    const target = await vault();
    const control = await vault();
    const command = (subject: typeof target) => ({
      requestId: crypto.randomUUID(),
      expectedVaultRevision: expectedObjectRevision === null ? 0 : 1,
      expectedKeyRevision: 1,
      expectedObjectRevision,
      object: {
        ...object(subject),
        revision: (expectedObjectRevision ?? 0) + 1,
      },
    });
    if (expectedObjectRevision !== null) {
      for (const subject of [target, control])
        await commitObjectMutation(env.KEYORA_DB, subject.accountId, {
          requestId: crypto.randomUUID(),
          expectedVaultRevision: 0,
          expectedKeyRevision: 1,
          expectedObjectRevision: null,
          object: object(subject),
        });
    }
    let count = 0;
    await commitObjectMutation(
      instrument((statements) => {
        count = statements.length;
        return statements;
      }),
      control.accountId,
      command(control),
    );
    const input = command(target);
    await everyBoundary(count, (db) =>
      commitObjectMutation(db, target.accountId, input),
    );
    await commitObjectMutation(env.KEYORA_DB, target.accountId, input);
    expect(
      await readVaultSnapshot(env.KEYORA_DB, target.accountId),
    ).toMatchObject({
      vaultRevision: input.expectedVaultRevision + 1,
      objects: [{ revision: input.object.revision }],
    });
  }
}, 30_000);

it("rolls back generations, data, versions and receipts at every restore commit boundary", async () => {
  async function staged() {
    const subject = await vault();
    const generationId = generationIdSchema.parse(crypto.randomUUID());
    const created = await createRestoreGeneration(
      env.KEYORA_DB,
      subject.accountId,
      generationId,
    );
    await uploadRestoreChunk(
      env.KEYORA_DB,
      subject.accountId,
      generationId,
      "fixture",
      0,
      [object(subject, generationId)],
    );
    await freezeRestoreGeneration(
      env.KEYORA_DB,
      subject.accountId,
      generationId,
    );
    return { subject, input: { requestId: crypto.randomUUID(), ...created } };
  }
  const target = await staged();
  const control = await staged();
  let count = 0;
  await commitRestoreGeneration(
    instrument((statements) => {
      count = statements.length;
      return statements;
    }),
    control.subject.accountId,
    control.input,
  );
  await everyBoundary(count, (db) =>
    commitRestoreGeneration(db, target.subject.accountId, target.input),
  );
  await commitRestoreGeneration(
    env.KEYORA_DB,
    target.subject.accountId,
    target.input,
  );
  expect(
    await readVaultSnapshot(env.KEYORA_DB, target.subject.accountId),
  ).toMatchObject({
    generationId: target.input.generationId,
    vaultRevision: 1,
  });
}, 30_000);

it("rejects stale key revisions in mutations and frozen restore commits without changing state", async () => {
  const subject = await vault();
  const generationId = generationIdSchema.parse(crypto.randomUUID());
  const created = await createRestoreGeneration(
    env.KEYORA_DB,
    subject.accountId,
    generationId,
  );
  await uploadRestoreChunk(
    env.KEYORA_DB,
    subject.accountId,
    generationId,
    "fixture",
    0,
    [object(subject, generationId)],
  );
  await freezeRestoreGeneration(env.KEYORA_DB, subject.accountId, generationId);
  await env.KEYORA_DB.prepare(
    "UPDATE vaults SET key_revision = 2 WHERE account_id = ?",
  )
    .bind(subject.accountId)
    .run();
  const before = await state();
  const command = {
    requestId: crypto.randomUUID(),
    expectedVaultRevision: 0,
    expectedKeyRevision: 1,
    expectedObjectRevision: null,
    object: object(subject),
  };
  await expect(
    commitObjectMutation(env.KEYORA_DB, subject.accountId, command),
  ).rejects.toBeInstanceOf(VaultConflictError);
  await expect(
    commitRestoreGeneration(env.KEYORA_DB, subject.accountId, {
      requestId: crypto.randomUUID(),
      ...created,
    }),
  ).rejects.toBeInstanceOf(VaultConflictError);
  expect(await state()).toEqual(before);
  await commitObjectMutation(env.KEYORA_DB, subject.accountId, {
    ...command,
    expectedKeyRevision: 2,
  });
  expect(
    await readVaultSnapshot(env.KEYORA_DB, subject.accountId),
  ).toMatchObject({ vaultRevision: 1, keyRevision: 2 });
});

it("rolls back staging creation, grouped upload and freeze at every batch boundary", async () => {
  const target = await vault();
  const control = await vault();
  const targetGeneration = generationIdSchema.parse(crypto.randomUUID());
  const controlGeneration = generationIdSchema.parse(crypto.randomUUID());
  let count = 0;
  const observed = instrument((statements) => {
    count = statements.length;
    return statements;
  });
  await createRestoreGeneration(observed, control.accountId, controlGeneration);
  await everyBoundary(count, (db) =>
    createRestoreGeneration(db, target.accountId, targetGeneration),
  );
  await createRestoreGeneration(
    env.KEYORA_DB,
    target.accountId,
    targetGeneration,
  );
  const items = (subject: typeof target, generation: typeof targetGeneration) =>
    Array.from({ length: 100 }, (_, index) => ({
      ...object(subject, generation),
      objectId: `fixture-${index}`,
    }));
  await uploadRestoreChunk(
    observed,
    control.accountId,
    controlGeneration,
    "fixture",
    0,
    items(control, controlGeneration),
  );
  await everyBoundary(count, (db) =>
    uploadRestoreChunk(
      db,
      target.accountId,
      targetGeneration,
      "fixture",
      0,
      items(target, targetGeneration),
    ),
  );
  await uploadRestoreChunk(
    env.KEYORA_DB,
    target.accountId,
    targetGeneration,
    "fixture",
    0,
    items(target, targetGeneration),
  );
  await freezeRestoreGeneration(observed, control.accountId, controlGeneration);
  await everyBoundary(count, (db) =>
    freezeRestoreGeneration(db, target.accountId, targetGeneration),
  );
  expect(
    await freezeRestoreGeneration(
      env.KEYORA_DB,
      target.accountId,
      targetGeneration,
    ),
  ).toMatchObject({ objectCount: 100 });
  expect(
    await readVaultSnapshot(env.KEYORA_DB, target.accountId),
  ).toMatchObject({
    generationId: target.generationId,
    vaultRevision: 0,
    objects: [],
  });
}, 30_000);
