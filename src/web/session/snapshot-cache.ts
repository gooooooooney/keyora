import { createSnapshotCache } from "../../core/vault/snapshot-cache";

/**
 * Web 平台的密文快照缓存：IndexedDB 存储适配器。
 *
 * 只保存服务器已经持有的密文快照（对象密文、密钥信封和版本元数据），
 * 不保存也不派生任何密钥、主密码、恢复密钥或明文记录。纯逻辑见
 * src/core/vault/snapshot-cache.ts；应用外壳的 Service Worker 缓存与
 * 本模块无关，且永不缓存 /api/* 响应。
 */

const DB_NAME = "keyora-vault-cache";
const DB_VERSION = 1;
const SNAPSHOT_STORE = "snapshots";
const META_STORE = "meta";
const LAST_EMAIL_KEY = "last";

function openCacheDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: "accountEmail" });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function requestDone(request: IDBRequest): Promise<void> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("idb failed"));
  });
}

function createIdbSnapshotStorage() {
  async function transact(
    mode: IDBTransactionMode,
    run: (snapshots: IDBObjectStore, meta: IDBObjectStore) => IDBRequest[],
  ): Promise<boolean> {
    const db = await openCacheDatabase();
    if (!db) return false;
    try {
      const tx = db.transaction([SNAPSHOT_STORE, META_STORE], mode);
      const requests = run(
        tx.objectStore(SNAPSHOT_STORE),
        tx.objectStore(META_STORE),
      );
      await Promise.all(requests.map(requestDone));
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error("idb aborted"));
        tx.onerror = () => reject(tx.error ?? new Error("idb failed"));
      });
      return true;
    } catch {
      return false;
    } finally {
      db.close();
    }
  }
  return {
    async get(accountEmail: string) {
      const db = await openCacheDatabase();
      if (!db) return null;
      try {
        const value = await new Promise<unknown>((resolve) => {
          const tx = db.transaction(SNAPSHOT_STORE, "readonly");
          const request = tx.objectStore(SNAPSHOT_STORE).get(accountEmail);
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => resolve(null);
        });
        return value && typeof value === "object"
          ? (value as { snapshot: unknown; savedAt: number })
          : null;
      } finally {
        db.close();
      }
    },
    async set(accountEmail: string, snapshot: unknown, savedAt: number) {
      await transact("readwrite", (snapshots, meta) => [
        snapshots.put({ accountEmail, snapshot, savedAt }),
        meta.put({ id: LAST_EMAIL_KEY, accountEmail }),
      ]);
    },
    async remove(accountEmail: string) {
      const db = await openCacheDatabase();
      if (!db) return;
      try {
        const tx = db.transaction([SNAPSHOT_STORE, META_STORE], "readwrite");
        tx.objectStore(SNAPSHOT_STORE).delete(accountEmail);
        // 只有“最近使用账号”就是当前被删账号时才清除标记，
        // 避免删除账号 A 时误清账号 B 的最近使用记录。
        const request = tx.objectStore(META_STORE).get(LAST_EMAIL_KEY);
        request.onsuccess = () => {
          const value = request.result as { accountEmail?: unknown } | null;
          if (
            value &&
            typeof value.accountEmail === "string" &&
            value.accountEmail === accountEmail
          )
            tx.objectStore(META_STORE).delete(LAST_EMAIL_KEY);
        };
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error ?? new Error("idb aborted"));
          tx.onerror = () => reject(tx.error ?? new Error("idb failed"));
        });
      } catch {
        // 清理失败不阻断退出或删除流程。
      } finally {
        db.close();
      }
    },
    async getLastEmail() {
      const db = await openCacheDatabase();
      if (!db) return null;
      try {
        return await new Promise<string | null>((resolve) => {
          const tx = db.transaction(META_STORE, "readonly");
          const request = tx.objectStore(META_STORE).get(LAST_EMAIL_KEY);
          request.onsuccess = () => {
            const value = request.result as { accountEmail?: unknown } | null;
            resolve(
              value && typeof value.accountEmail === "string"
                ? value.accountEmail
                : null,
            );
          };
          request.onerror = () => resolve(null);
        });
      } finally {
        db.close();
      }
    },
  };
}

export { createIdbSnapshotStorage };

export const defaultSnapshotCache = createSnapshotCache(
  createIdbSnapshotStorage(),
);
