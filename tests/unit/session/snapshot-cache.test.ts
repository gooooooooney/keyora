import { expect, it, vi } from "vitest";
import { accountVaultSchema } from "../../../src/contracts/vault";
import {
  createSnapshotCache,
  type SnapshotCacheStorage,
} from "../../../src/core/vault/snapshot-cache";
import { createIdbSnapshotStorage } from "../../../src/web/session/snapshot-cache";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

const EMAIL = "Member@Example.com ";
const snapshot = accountVaultSchema.parse({
  vaultId: fixture.command.vaultId,
  generationId: fixture.command.generationId,
  vaultRevision: 0,
  keyRevision: 1,
  masterEnvelope: fixture.command.masterEnvelope,
  recoveryEnvelope: fixture.command.recoveryEnvelope,
  objects: [],
  trash: [],
});
function memoryStorage(): SnapshotCacheStorage {
  const snapshots = new Map<string, { snapshot: unknown; savedAt: number }>();
  let lastEmail: string | null = null;
  return {
    async get(accountEmail) {
      return snapshots.get(accountEmail) ?? null;
    },
    async set(accountEmail, value, savedAt) {
      snapshots.set(accountEmail, { snapshot: value, savedAt });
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

it("round-trips the ciphertext snapshot per normalized account", async () => {
  const cache = createSnapshotCache(memoryStorage());
  const saved = await cache.read(EMAIL);
  expect(saved).toBeNull();
  await cache.write(EMAIL, snapshot);
  const cached = await cache.read(EMAIL);
  expect(cached).toMatchObject({
    snapshot,
    savedAt: expect.any(Number),
  });
  expect(await cache.read("member@example.com")).toMatchObject({
    snapshot,
  });
  expect(await cache.readLastEmail()).toBe("member@example.com");
  await cache.clear(EMAIL);
  expect(await cache.read(EMAIL)).toBeNull();
  expect(await cache.readLastEmail()).toBeNull();
});

it("fails closed on malformed cached content instead of presenting it", async () => {
  const store = memoryStorage();
  await store.set("member@example.com", { broken: true }, 123);
  const cache = createSnapshotCache(store);
  expect(await cache.read("member@example.com")).toBeNull();
  await store.set("member@example.com", { ...snapshot, vaultId: 42 }, 123);
  expect(await cache.read("member@example.com")).toBeNull();
});

it("keeps working when no IndexedDB is available", async () => {
  const absent: SnapshotCacheStorage = {
    async get() {
      throw new Error("no storage");
    },
    async set() {
      throw new Error("no storage");
    },
    async remove() {
      throw new Error("no storage");
    },
    async getLastEmail() {
      throw new Error("no storage");
    },
  };
  const cache = createSnapshotCache(absent);
  expect(await cache.read(EMAIL)).toBeNull();
  expect(await cache.readLastEmail()).toBeNull();
  await expect(cache.write(EMAIL, snapshot)).resolves.toBeUndefined();
  await expect(cache.clear(EMAIL)).resolves.toBeUndefined();
});

/** 最小可用的 IndexedDB 内存替身：只覆盖本适配器用到的 API 面。 */
function createFakeIndexedDb() {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();
  const keyPaths: Record<string, string> = {
    snapshots: "accountEmail",
    meta: "id",
  };
  type RequestLike = {
    result: unknown;
    error: unknown;
    onsuccess: (() => void) | null;
    onerror: (() => void) | null;
    onupgradeneeded: (() => void) | null;
  };
  function open(name: string) {
    const request: RequestLike = {
      result: null,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    queueMicrotask(() => {
      let stores = databases.get(name);
      const fresh = !stores;
      if (!stores) {
        stores = new Map();
        databases.set(name, stores);
      }
      const db = stores;
      request.result = {
        objectStoreNames: {
          contains: (storeName: string) => db.has(storeName),
        },
        createObjectStore: (storeName: string) => {
          db.set(storeName, new Map());
        },
        transaction: (storeNames: string | string[]) => {
          const names =
            typeof storeNames === "string" ? [storeNames] : storeNames;
          let pending = 0;
          let checking = false;
          const tx = {
            oncomplete: null as (() => void) | null,
            onabort: null as (() => void) | null,
            onerror: null as (() => void) | null,
            objectStore(storeName: string) {
              if (!names.includes(storeName))
                throw new Error("store not in transaction scope");
              const rows = db.get(storeName);
              if (!rows) throw new Error("missing object store");
              const keyPath = keyPaths[storeName];
              function issue(execute: (request: RequestLike) => void) {
                const issued: RequestLike = {
                  result: null,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                  onupgradeneeded: null,
                };
                pending += 1;
                queueMicrotask(() => {
                  try {
                    execute(issued);
                    issued.onsuccess?.();
                  } catch (error) {
                    issued.error = error;
                    issued.onerror?.();
                  } finally {
                    pending -= 1;
                    scheduleCheck();
                  }
                });
                return issued;
              }
              return {
                get(key: string) {
                  return issue((request) => {
                    request.result = rows.get(key) ?? null;
                  });
                },
                put(value: Record<string, unknown>) {
                  return issue(() => {
                    rows.set(String(value[keyPath]), value);
                  });
                },
                delete(key: string) {
                  return issue(() => {
                    rows.delete(key);
                  });
                },
              };
            },
          };
          function scheduleCheck() {
            if (checking) return;
            checking = true;
            // 真实 IndexedDB 的 complete 事件在所有成功回调之后的任务轮里
            // 触发；用 setTimeout 模拟，避免微任务抢先于调用方的 oncomplete 注册。
            setTimeout(() => {
              checking = false;
              if (pending === 0) tx.oncomplete?.();
              else scheduleCheck();
            }, 0);
          }
          scheduleCheck();
          return tx;
        },
        close() {},
      };
      if (fresh) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
  return { open };
}

it("web IndexedDB keeps other accounts' last-used marker when clearing one", async () => {
  vi.stubGlobal("indexedDB", createFakeIndexedDb());
  try {
    const storage = createIdbSnapshotStorage();
    await storage.set("account-a@example.com", snapshot, 1000);
    await storage.set("account-b@example.com", snapshot, 2000);
    expect(await storage.getLastEmail()).toBe("account-b@example.com");
    await storage.remove("account-a@example.com");
    expect(await storage.get("account-a@example.com")).toBeNull();
    expect(await storage.get("account-b@example.com")).not.toBeNull();
    expect(await storage.getLastEmail()).toBe("account-b@example.com");
    // 清理最后一个账号时标记仍应移除。
    await storage.remove("account-b@example.com");
    expect(await storage.get("account-b@example.com")).toBeNull();
    expect(await storage.getLastEmail()).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
