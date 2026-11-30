import {
  type FolderColor,
  RETENTION_MS,
  type RecordDraft,
  recordSchema,
  type VaultData,
  type VaultRecord,
  vaultDataSchema,
  withoutFolder,
} from "../../core/domain/vault";
import { demoProof } from "./backup";
import {
  createDemoData,
  DEMO_MASTER,
  DEMO_RECOVERY,
  type Scenario,
} from "./seed";

export class DemoConflict extends Error {
  constructor(public readonly current: VaultRecord) {
    super("另一设备已修改此记录，请核对两个版本。");
  }
}
export type StillCurrent = () => boolean;

export function createDemoService({
  initialData = createDemoData(),
  delayMs = 150,
  now = Date.now,
}: {
  initialData?: VaultData;
  delayMs?: number;
  now?: () => number;
} = {}) {
  let serialized = JSON.stringify(initialData);
  let master = demoProof(DEMO_MASTER);
  let recovery = demoProof(DEMO_RECOVERY);
  let revision = 1;

  function read(): VaultData {
    const data = vaultDataSchema.parse(JSON.parse(serialized));
    const records = data.records.filter(
      (record) =>
        record.deletedAt === null || record.deletedAt + RETENTION_MS > now(),
    );
    if (records.length !== data.records.length) {
      serialized = JSON.stringify({ ...data, records });
      revision++;
    }
    return { ...data, records };
  }
  function update(data: VaultData): VaultData {
    const parsed = vaultDataSchema.safeParse(data);
    if (!parsed.success)
      throw new Error("密码库数据超出上限或关联无效，当前数据未改变。");
    serialized = JSON.stringify(parsed.data);
    revision++;
    return read();
  }
  async function wait(scenario: Scenario, current: StillCurrent) {
    await new Promise((resolve) =>
      setTimeout(resolve, scenario === "slow" ? 1600 : delayMs),
    );
    if (!current()) throw new DOMException("Session changed", "AbortError");
    if (scenario === "offline")
      throw new Error(
        "当前处于模拟断网状态。草稿已保留，请切回正常体验后重试。",
      );
  }
  async function verify(password: string) {
    if ((await demoProof(password)) !== (await master))
      throw new Error("主密码不正确，请重试。");
  }
  return {
    get revision() {
      return revision;
    },
    snapshot: read,
    async unlock(password: string, scenario: Scenario, current: StillCurrent) {
      await wait(scenario, current);
      if (scenario === "load-failed")
        throw new Error("密码库加载失败。请切回正常体验后重试。");
      await verify(password);
      if (!current()) throw new DOMException("Session changed", "AbortError");
      return read();
    },
    async setup(password: string, current: StillCurrent) {
      const key = `DEMO-${crypto.randomUUID().toUpperCase()}`;
      const proofs = await Promise.all([demoProof(password), demoProof(key)]);
      if (!current()) throw new DOMException("Session changed", "AbortError");
      master = Promise.resolve(proofs[0]);
      recovery = Promise.resolve(proofs[1]);
      update({ records: [], folders: [] });
      return key;
    },
    async save(
      draft: RecordDraft,
      id: string,
      expected: number | null,
      scenario: Scenario,
      current: StillCurrent,
    ) {
      await wait(scenario, current);
      const data = read();
      const existing = data.records.find((record) => record.id === id);
      if (scenario === "conflict" && existing) {
        const incoming = {
          ...existing,
          notes: "另一设备的修改（演示）",
          revision: existing.revision + 1,
          modifiedAt: now(),
        };
        update({
          ...data,
          records: data.records.map((record) =>
            record.id === id ? incoming : record,
          ),
        });
        throw new DemoConflict(incoming);
      }
      if (expected !== null && (!existing || existing.revision !== expected)) {
        if (existing) throw new DemoConflict(existing);
        throw new Error("此记录已被删除，请返回列表。");
      }
      if (expected === null && existing) throw new Error("记录 ID 已存在。");
      const parsed = recordSchema.safeParse({
        ...draft,
        id,
        revision: (existing?.revision ?? 0) + 1,
        deletedAt: null,
        modifiedAt: now(),
      });
      if (!parsed.success)
        throw new Error("名称和密码不能为空，且字段长度必须在允许范围内。");
      const record = parsed.data;
      if (
        record.folderId !== null &&
        !data.folders.some((folder) => folder.id === record.folderId)
      )
        throw new Error("文件夹已删除，请重新选择。");
      return update({
        ...data,
        records: existing
          ? data.records.map((item) => (item.id === id ? record : item))
          : [record, ...data.records],
      });
    },
    async mutate(
      command:
        | { type: "trash" | "restore" | "purge" | "favorite"; id: string }
        | { type: "add-folder"; name: string; color?: FolderColor }
        | {
            type: "rename-folder";
            id: string;
            name: string;
            color?: FolderColor;
          }
        | { type: "delete-folder"; id: string },
      scenario: Scenario,
      current: StillCurrent,
    ) {
      await wait(scenario, current);
      const data = read();
      if (command.type === "add-folder" || command.type === "rename-folder") {
        const name = command.name.trim();
        if (!name || name.length > 80)
          throw new Error("文件夹名称须为 1 至 80 个字符。");
        if (command.type === "rename-folder") {
          if (!data.folders.some((folder) => folder.id === command.id))
            throw new Error("文件夹已不存在。");
          return update({
            ...data,
            folders: data.folders.map((folder) =>
              folder.id === command.id
                ? {
                    ...folder,
                    name,
                    color:
                      command.color === "default"
                        ? undefined
                        : (command.color ?? folder.color),
                  }
                : folder,
            ),
          });
        }
        return update({
          ...data,
          folders: [
            ...data.folders,
            {
              id: crypto.randomUUID(),
              name,
              ...(command.color && command.color !== "default"
                ? { color: command.color }
                : {}),
            },
          ],
        });
      }
      if (command.type === "delete-folder")
        return update(withoutFolder(data, command.id, now()));
      const record = data.records.find((item) => item.id === command.id);
      if (!record) throw new Error("记录已不存在。");
      if (command.type === "purge" && record.deletedAt === null)
        throw new Error("请先将账号移至回收站。");
      if (command.type === "purge")
        return update({
          ...data,
          records: data.records.filter((item) => item.id !== command.id),
        });
      const changed = {
        ...record,
        revision: record.revision + 1,
        modifiedAt: now(),
      };
      if (command.type === "trash") changed.deletedAt = changed.modifiedAt;
      if (command.type === "restore") changed.deletedAt = null;
      if (command.type === "favorite") changed.favorite = !changed.favorite;
      return update({
        ...data,
        records: data.records.map((item) =>
          item.id === record.id ? changed : item,
        ),
      });
    },
    async recover(
      key: string,
      password: string,
      scenario: Scenario,
      current: StillCurrent,
    ) {
      await wait(scenario, current);
      if (
        scenario === "wrong-recovery" ||
        (await demoProof(key.trim())) !== (await recovery)
      )
        throw new Error("恢复密钥不正确。邮箱验证码不能独立解密密码库。");
      const proof = await demoProof(password);
      if (!current()) throw new DOMException("Session changed", "AbortError");
      master = Promise.resolve(proof);
    },
    async changeMaster(previous: string, next: string, current: StillCurrent) {
      await verify(previous);
      const proof = await demoProof(next);
      if (!current()) throw new DOMException("Session changed", "AbortError");
      master = Promise.resolve(proof);
    },
    async replaceRecovery(
      password: string,
      key: string,
      current: StillCurrent,
    ) {
      await verify(password);
      const proof = await demoProof(key);
      if (!current()) throw new DOMException("Session changed", "AbortError");
      recovery = Promise.resolve(proof);
      return key;
    },
    async authorize(password: string, current: StillCurrent) {
      await verify(password);
      if (!current()) throw new DOMException("Session changed", "AbortError");
    },
    async replace(
      data: VaultData,
      expected: number,
      scenario: Scenario,
      current: StillCurrent,
    ) {
      await wait(scenario, current);
      if (scenario === "corrupt-backup")
        throw new Error("模拟损坏备份，当前数据未改变。");
      if (revision !== expected)
        throw new Error("密码库已变化，请重新校验备份和当前数据。");
      return update(vaultDataSchema.parse(data));
    },
    clear() {
      return update({ records: [], folders: [] });
    },
  };
}
export type DemoService = ReturnType<typeof createDemoService>;
