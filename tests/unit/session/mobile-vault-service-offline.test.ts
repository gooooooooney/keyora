import { randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createMobileCryptoProvider } from "../../../apps/mobile/src/crypto/provider";
import { createMobileVaultService } from "../../../apps/mobile/src/session/vault-service";
import { VaultHttpError } from "../../../src/adapters/http/vault/client";
import {
  type AccountVault,
  accountVaultSchema,
  type ObjectBatch,
} from "../../../src/contracts/vault";
import { createCryptoEngine } from "../../../src/core/crypto/engine";
import {
  createSnapshotCache,
  type SnapshotCacheStorage,
} from "../../../src/core/vault/snapshot-cache";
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
const engine = createCryptoEngine(
  createMobileCryptoProvider({
    randomBytes: (length) => new Uint8Array(randomBytes(length)),
  }),
);

function memoryStorage(): SnapshotCacheStorage {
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
  };
}

const ORIGIN = "https://mobile.test";

function server(initial: AccountVault | null) {
  let current: AccountVault | null = initial;
  let snapshotError: VaultHttpError | null = null;
  const posted: ObjectBatch[] = [];
  const calls: string[] = [];
  const request = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : (input as Request).url,
      ORIGIN,
    );
    const method = init?.method ?? "GET";
    const path = url.pathname;
    calls.push(`${method} ${path}`);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    if (path === "/api/v1/vault" && method === "GET") {
      if (snapshotError) throw snapshotError;
      return new Response(JSON.stringify(current), { status: 200 });
    }
    if (path === "/api/v1/vault" && method === "POST") {
      const command = body as ObjectBatch;
      posted.push(command);
      current = accountVaultSchema.parse({
        ...header,
        vaultRevision: command.expectedVaultRevision + 1,
        objects: command.changes.flatMap((change) =>
          change.kind === "put" ? [change.object] : [],
        ),
      });
      return new Response(
        JSON.stringify({
          kind: "batch-committed",
          requestId: command.requestId,
          generationId: command.generationId,
          vaultRevision: command.expectedVaultRevision + 1,
          changedCount: command.changes.length,
        }),
        { status: 200 },
      );
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return {
    request,
    posted,
    calls,
    goOffline() {
      snapshotError = new VaultHttpError("unavailable", "连接中断。");
    },
    goOnline() {
      snapshotError = null;
    },
  };
}

function createService(
  target: ReturnType<typeof server>,
  storage = memoryStorage(),
) {
  const cache = createSnapshotCache(storage);
  const service = createMobileVaultService({
    baseUrl: "",
    request: target.request,
    getToken: () => "fictional-test-token",
    crypto: engine,
    cache,
  });
  service.setAccountEmail(EMAIL);
  return { service, cache, storage };
}

it("caches the snapshot after an online unlock", async () => {
  const target = server(header);
  const { service, storage } = createService(target);
  await service.unlock(fixture.masterPassword);
  await vi.waitFor(async () => {
    expect(await storage.getLastEmail()).toBe(EMAIL);
  });
});

it("unlocks offline from the cached snapshot and blocks writes", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const target = server(null);
  target.goOffline();
  const { service } = createService(target, store);
  const view = await service.unlock(fixture.masterPassword);
  expect(view).toMatchObject({ kind: "open", write: "idle" });
  expect(service.snapshotStatus().offlineSavedAt).toBe(1700000000000);
  let thrown: unknown = null;
  try {
    await service.apply({
      kind: "save-record",
      id: "record-offline",
      baseRevision: null,
      baseGenerationId: header.generationId,
      baseKeyRevision: 1,
      draft: {
        name: "离线账号",
        username: "offline@example.com",
        password: "fictional-offline-secret",
        website: "https://example.com",
        notes: "",
        folderId: null,
        favorite: false,
      },
    } as never);
  } catch (error) {
    thrown = error;
  }
  expect((thrown as { code?: string })?.code).toBe("unavailable");
  expect(target.posted).toHaveLength(0);
});

it("fails closed offline without any cached snapshot", async () => {
  const target = server(header);
  target.goOffline();
  const { service } = createService(target);
  let thrown: unknown = null;
  try {
    await service.unlock(fixture.masterPassword);
  } catch (error) {
    thrown = error;
  }
  expect((thrown as { code?: string })?.code).toBe("unavailable");
});

it("restores writes after connectivity returns", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const target = server(header);
  target.goOffline();
  const { service } = createService(target, store);
  await service.unlock(fixture.masterPassword);
  target.goOnline();
  const view = await service.refresh();
  expect(view.kind).toBe("open");
  expect(service.snapshotStatus().offlineSavedAt).toBeNull();
});

it("keeps the unlocked view when a background refresh goes offline", async () => {
  const target = server(header);
  const { service } = createService(target);
  await service.unlock(fixture.masterPassword);
  target.goOffline();
  const view = await service.refresh();
  expect(view).toMatchObject({ kind: "open", write: "idle" });
  // 断网软刷新会把当前视图标记为离线内容，UI 才能准确提示。
  expect(service.snapshotStatus().offlineSavedAt).not.toBeNull();
});

it("serves preferCache inspect and unlock with zero network requests", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const target = server(null);
  target.goOffline();
  const { service } = createService(target, store);
  const inspected = await service.inspect({ preferCache: true });
  expect(inspected).toMatchObject({ kind: "locked" });
  expect(service.snapshotStatus().offlineSavedAt).toBe(1700000000000);
  const view = await service.unlock(fixture.masterPassword, {
    preferCache: true,
  });
  expect(view).toMatchObject({ kind: "open", write: "idle" });
  expect(target.calls).toHaveLength(0);
});

it("serves preferCache vault-key unlock without any network request while online", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const target = server(header);
  const { service } = createService(target, store);
  const unlocked = await service.unlock(fixture.masterPassword, {
    preferCache: true,
  });
  expect(unlocked).toMatchObject({ kind: "open", write: "idle" });
  const exported = service.exportActiveVaultKey();
  if (!exported) throw new Error("unexpected state");
  service.lock();
  const view = await service.unlockWithVaultKey(exported, {
    preferCache: true,
  });
  expect(view).toMatchObject({ kind: "open", write: "idle" });
  expect(target.calls).toHaveLength(0);
});

it("does not retry failed network probes when refreshing from offline state", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const calls: string[] = [];
  const request = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : (input as Request).url,
      ORIGIN,
    );
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    throw new TypeError("Network request failed");
  }) as typeof fetch;
  const cache = createSnapshotCache(store);
  const service = createMobileVaultService({
    baseUrl: "",
    request,
    getToken: () => "fictional-test-token",
    crypto: engine,
    cache,
  });
  service.setAccountEmail(EMAIL);
  await service.unlock(fixture.masterPassword, { preferCache: true });
  expect(calls).toHaveLength(0);

  const view = await service.refresh();
  expect(view).toMatchObject({ kind: "open", write: "idle" });
  expect(service.snapshotStatus().offlineSavedAt).toBe(1700000000000);
  // 离线状态下的刷新探测禁用自动重试，避免断网/弱网时重复等待。
  expect(calls).toHaveLength(1);
});
