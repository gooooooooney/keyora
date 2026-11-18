import { z } from "zod";

const idSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9_-]+$/);

export const recordSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1, "请输入名称").max(200),
  username: z.string().max(500),
  password: z.string().min(1, "请输入密码").max(2000),
  website: z.string().max(2000),
  notes: z.string().max(10000),
  folderId: idSchema.nullable(),
  favorite: z.boolean(),
  revision: z.number().int().positive(),
  deletedAt: z.number().nonnegative().nullable(),
});
export const folderSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(80),
});
export const vaultDataSchema = z
  .object({
    records: z.array(recordSchema).max(5000),
    folders: z.array(folderSchema).max(200),
  })
  .superRefine((data, context) => {
    const folderIds = new Set(data.folders.map((folder) => folder.id));
    if (
      folderIds.size !== data.folders.length ||
      new Set(data.records.map((record) => record.id)).size !==
        data.records.length
    ) {
      context.addIssue({ code: "custom", message: "备份包含重复 ID" });
    }
    if (
      data.records.some(
        (record) => record.folderId !== null && !folderIds.has(record.folderId),
      )
    ) {
      context.addIssue({ code: "custom", message: "备份包含不存在的文件夹" });
    }
  });
export type VaultRecord = z.infer<typeof recordSchema>;
export type VaultFolder = z.infer<typeof folderSchema>;
export type VaultData = z.infer<typeof vaultDataSchema>;
export type RecordDraft = Omit<VaultRecord, "id" | "revision" | "deletedAt">;
export type VaultScope = "all" | "favorites" | "trash" | `folder:${string}`;
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function selectRecords(
  data: VaultData,
  scope: VaultScope,
  query: string,
): VaultRecord[] {
  const search = query.trim().toLocaleLowerCase();
  return data.records.filter((record) => {
    if ((record.deletedAt !== null) !== (scope === "trash")) return false;
    if (scope === "favorites" && !record.favorite) return false;
    if (scope.startsWith("folder:") && record.folderId !== scope.slice(7))
      return false;
    return [record.name, record.username, record.website].some((value) =>
      value.toLocaleLowerCase().includes(search),
    );
  });
}

export function withoutFolder(data: VaultData, id: string): VaultData {
  return {
    folders: data.folders.filter((folder) => folder.id !== id),
    records: data.records.map((record) =>
      record.folderId === id
        ? { ...record, folderId: null, revision: record.revision + 1 }
        : record,
    ),
  };
}

export function csvFor(data: VaultData): string {
  function escapeCell(value: string) {
    const safe =
      /^[\t\r\n]/.test(value) ||
      /^[\s\p{Cf}\p{Cc}]*[=+@-]/u.test(value.normalize("NFKC"))
        ? `'${value}`
        : value;
    return `"${safe.replaceAll('"', '""')}"`;
  }
  const rows = [
    ["名称", "用户名", "密码", "网址", "备注"],
    ...data.records
      .filter((record) => record.deletedAt === null)
      .map((record) => [
        record.name,
        record.username,
        record.password,
        record.website,
        record.notes,
      ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(escapeCell).join(",")).join("\r\n")}`;
}
