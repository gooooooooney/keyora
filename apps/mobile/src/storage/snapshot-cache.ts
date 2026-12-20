import { createSnapshotCache } from "@keyora/core/vault/snapshot-cache";
import { File, Paths } from "expo-file-system";

/**
 * 移动平台的密文快照缓存：应用缓存目录下的单个 JSON 文件。
 *
 * 只保存服务器已经持有的密文快照（对象密文、密钥信封和版本元数据），
 * 不保存也不派生任何密钥、主密码、恢复密钥或明文记录；主密码校验
 * 仍在本地完成。缓存目录可能被系统清理，清理后仅影响离线可用性，
 * 下次联网会自动重建。纯逻辑见 src/core/vault/snapshot-cache.ts。
 */

const SNAPSHOT_FILE = "vault-snapshot.json";

type StoredSnapshotFile = {
  accountEmail: string;
  snapshot: unknown;
  savedAt: number;
};

function snapshotFile() {
  return new File(Paths.cache, SNAPSHOT_FILE);
}

async function readStoredFile(): Promise<StoredSnapshotFile | null> {
  try {
    const file = snapshotFile();
    if (!file.exists) return null;
    const raw = JSON.parse(await file.text()) as unknown;
    if (!raw || typeof raw !== "object") return null;
    const candidate = raw as Partial<StoredSnapshotFile>;
    if (
      typeof candidate.accountEmail !== "string" ||
      typeof candidate.savedAt !== "number" ||
      !("snapshot" in candidate)
    ) {
      return null;
    }
    return {
      accountEmail: candidate.accountEmail,
      snapshot: candidate.snapshot,
      savedAt: candidate.savedAt,
    };
  } catch {
    return null;
  }
}

function createFileSnapshotStorage() {
  return {
    async get(accountEmail: string) {
      const stored = await readStoredFile();
      if (!stored || stored.accountEmail !== accountEmail) return null;
      return { snapshot: stored.snapshot, savedAt: stored.savedAt };
    },
    async set(
      accountEmail: string,
      snapshot: unknown,
      savedAt: number,
    ): Promise<void> {
      const file = snapshotFile();
      await file.write(
        JSON.stringify({
          accountEmail,
          snapshot,
          savedAt,
        } satisfies StoredSnapshotFile),
      );
    },
    async remove(accountEmail: string): Promise<void> {
      const stored = await readStoredFile();
      if (stored && stored.accountEmail !== accountEmail) return;
      const file = snapshotFile();
      if (file.exists) file.delete();
    },
    async getLastEmail() {
      return (await readStoredFile())?.accountEmail ?? null;
    },
  };
}

export const mobileSnapshotCache = createSnapshotCache(
  createFileSnapshotStorage(),
);
