import { expect, it, vi } from "vitest";
import {
  VaultHttpError,
  type VaultTransport,
} from "../../../src/adapters/http/vault/client";
import {
  type AccountVault,
  accountVaultSchema,
  type ObjectBatch,
} from "../../../src/contracts/vault";
import type { VaultTask } from "../../../src/contracts/vault-worker";
import { objectIdSchema } from "../../../src/core/crypto/protocol";
import {
  createSnapshotCache,
  type SnapshotCacheStorage,
} from "../../../src/core/vault/snapshot-cache";
import { createVaultRuntime } from "../../../src/web/session/vault-runtime";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

const EMAIL = "member@example.com";
const header = accountVaultSchema.parse({
  vaultId: fixture.command.vaultId,
  generationId: fixture.command.generationId,
  vaultRevision: 0,
  keyRevision: 1,
  masterEnvelope: fixture.command.masterEnvelope,
  recoveryEnvelope: fixture.command.recoveryEnvelope,
  objects: [],
  trash: [],
});
const save: VaultTask = {
  kind: "apply",
  intent: {
    kind: "save-record",
    id: objectIdSchema.parse("record-offline"),
    baseRevision: null,
    baseGenerationId: header.generationId,
    baseKeyRevision: 1,
    draft: {
      name: "离线测试账号",
      username: "offline@example.com",
      password: "fictional-offline-record-secret",
      website: "https://example.com",
      notes: "",
      folderId: null,
      favorite: false,
    },
  },
};
function unlockTask(): VaultTask {
  return {
    kind: "unlock",
    accountEmail: EMAIL,
    masterPassword: fixture.masterPassword,
  };
}
function memoryStorage(): SnapshotCacheStorage & {
  readBack(email: string): { snapshot: unknown; savedAt: number } | null;
} {
  const snapshots = new Map<string, { snapshot: unknown; savedAt: number }>();
  let lastEmail: string | null = null;
  return {
    async get(accountEmail) {
      return snapshots.get(accountEmail) ?? null;
    },
    async set(accountEmail, snapshot, savedAt) {
      snapshots.set(accountEmail, { snapshot, savedAt });
      lastEmail = accountEmail;
    },
    async remove(accountEmail) {
      snapshots.delete(accountEmail);
      if (lastEmail === accountEmail) lastEmail = null;
    },
    async getLastEmail() {
      return lastEmail;
    },
    readBack(accountEmail) {
      return snapshots.get(accountEmail) ?? null;
    },
  };
}
function server(initial: AccountVault | null) {
  let current: AccountVault | null = initial;
  let snapshotError: Error | null = null;
  const posted: ObjectBatch[] = [];
  const transport: VaultTransport = {
    restore: {} as VaultTransport["restore"],
    rotateKeys: async () => {
      throw new Error("not used");
    },
    deleteAccount: async () => {
      throw new Error("not used");
    },
    snapshot: async () => {
      if (snapshotError) throw snapshotError;
      return current;
    },
    create: async (command) => ({
      kind: "vault-created",
      requestId: command.requestId,
      vaultId: command.vaultId,
      generationId: command.generationId,
      vaultRevision: 0,
      keyRevision: 1,
    }),
    batch: async (command) => {
      posted.push(command);
      current = accountVaultSchema.parse({
        ...header,
        vaultRevision: command.expectedVaultRevision + 1,
        objects: command.changes.flatMap((change) =>
          change.kind === "put" ? [change.object] : [],
        ),
      });
      return {
        kind: "batch-committed",
        requestId: command.requestId,
        generationId: command.generationId,
        vaultRevision: command.expectedVaultRevision + 1,
        changedCount: command.changes.length,
      };
    },
    receipt: async () => null,
  };
  return {
    transport,
    posted,
    goOffline() {
      snapshotError = new VaultHttpError(
        "unavailable",
        "连接中断，请联网后重新读取密码库。",
      );
    },
    goOnline() {
      snapshotError = null;
    },
    set(value: AccountVault | null) {
      current = value;
    },
  };
}
const run = (runtime: ReturnType<typeof createVaultRuntime>, task: VaultTask) =>
  runtime.execute(crypto.randomUUID(), task);
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

it("caches the fresh snapshot after an online unlock", async () => {
  const store = memoryStorage();
  const cache = createSnapshotCache(store);
  const target = server(header);
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  await vi.waitFor(() => {
    expect(store.readBack(EMAIL)).not.toBeNull();
  });
  expect(await store.getLastEmail()).toBe(EMAIL);
  runtime.dispose();
});

it("unlocks offline from the cached snapshot and blocks writes", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const batchSpy = vi.spyOn(target.transport, "batch");
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, unlockTask());
  expect(reply).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "open", write: "idle" },
  });
  expect(batchSpy).not.toHaveBeenCalled();
  const attempt = await run(runtime, save);
  expect(attempt).toMatchObject({ kind: "error", code: "unavailable" });
  expect(batchSpy).not.toHaveBeenCalled();
  runtime.dispose();
});

it("fails closed offline when no snapshot has ever been cached", async () => {
  const cache = createSnapshotCache(memoryStorage());
  const target = server(header);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, unlockTask());
  expect(reply).toMatchObject({ kind: "error", code: "unavailable" });
  runtime.dispose();
});

it("clears the offline marker after connectivity returns", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  target.goOnline();
  target.set(header);
  const refreshReply = await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  expect(refreshReply).toMatchObject({
    kind: "result",
    view: { kind: "open" },
  });
  expect((refreshReply as { offline?: unknown }).offline).toBeUndefined();
  const saveReply = await run(runtime, save);
  expect(saveReply).toMatchObject({
    kind: "result",
    view: { kind: "open", write: "idle" },
  });
  expect(target.posted).toHaveLength(1);
  runtime.dispose();
});

it("keeps the unlocked session when a background refresh goes offline", async () => {
  const cache = createSnapshotCache(memoryStorage());
  const target = server(header);
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  target.goOffline();
  const reply = await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  expect(reply).toMatchObject({
    kind: "result",
    view: { kind: "open", write: "idle" },
  });
  runtime.dispose();
});

it("presents the cached snapshot as locked for offline inspection", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, {
    kind: "inspect",
    accountEmail: EMAIL,
  });
  expect(reply).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "locked" },
  });
  runtime.dispose();
});

it("clears the cached snapshot when the vault disappears server-side", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  await flush();
  expect(store.readBack(EMAIL)).toBeNull();
  expect(await store.getLastEmail()).toBeNull();
  runtime.dispose();
});

it("still rejects a wrong master password against the cached snapshot", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, {
    kind: "unlock",
    accountEmail: EMAIL,
    masterPassword: "definitely-not-the-master-password",
  });
  expect(reply).toMatchObject({
    kind: "error",
    code: "invalid",
    view: { kind: "locked" },
  });
  runtime.dispose();
});
