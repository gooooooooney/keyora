import { type AccountVault, accountVaultSchema } from "../../contracts/vault";

/**
 * 离线访问缓存（P08 一期，只读）的纯逻辑，Web 与移动端共用。
 *
 * 只保存服务器已经持有的密文快照（对象密文、密钥信封和版本元数据），
 * 不保存也不派生任何密钥、主密码、恢复密钥或明文记录。离线解锁仍然
 * 需要主密码在本地完成 Argon2id 派生和解封，错误的主密码无法解开缓存。
 * 平台存储（浏览器 IndexedDB / 移动端文件）通过 SnapshotCacheStorage 注入。
 */

export type CachedVaultSnapshot = {
  snapshot: AccountVault;
  savedAt: number;
};

export type SnapshotCacheStorage = {
  get(accountEmail: string): Promise<{
    snapshot: unknown;
    savedAt: number;
  } | null>;
  /** 写入快照的同时记录“最近使用账号”，供离线入口读取。 */
  set(accountEmail: string, snapshot: unknown, savedAt: number): Promise<void>;
  /** 删除快照并清除“最近使用账号”记录。 */
  remove(accountEmail: string): Promise<void>;
  getLastEmail(): Promise<string | null>;
};

export type SnapshotCache = {
  read(accountEmail: string): Promise<CachedVaultSnapshot | null>;
  write(accountEmail: string, snapshot: AccountVault): Promise<void>;
  clear(accountEmail: string): Promise<void>;
  readLastEmail(): Promise<string | null>;
};

export function normalizeCacheEmail(accountEmail: string): string {
  return accountEmail.trim().toLowerCase();
}

export function createSnapshotCache(
  storage: SnapshotCacheStorage,
): SnapshotCache {
  return {
    async read(accountEmail) {
      try {
        const stored = await storage.get(normalizeCacheEmail(accountEmail));
        if (!stored) return null;
        const parsed = accountVaultSchema.safeParse(stored.snapshot);
        if (!parsed.success) return null;
        return {
          snapshot: parsed.data,
          savedAt:
            typeof stored.savedAt === "number" && stored.savedAt > 0
              ? stored.savedAt
              : 0,
        };
      } catch {
        return null;
      }
    },
    async write(accountEmail, snapshot) {
      const normalized = normalizeCacheEmail(accountEmail);
      try {
        await storage.set(normalized, snapshot, Date.now());
      } catch {
        // 缓存失败不影响在线流程。
      }
    },
    async clear(accountEmail) {
      try {
        await storage.remove(normalizeCacheEmail(accountEmail));
      } catch {
        // 清理失败不阻断退出或删除流程。
      }
    },
    async readLastEmail() {
      try {
        const email = await storage.getLastEmail();
        return email ? normalizeCacheEmail(email) : null;
      } catch {
        return null;
      }
    },
  };
}
