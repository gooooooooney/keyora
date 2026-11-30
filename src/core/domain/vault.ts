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
  modifiedAt: z.number().int().nonnegative().optional(),
});
export const folderColors = {
  default: { label: "默认", hex: "#8E8E93" },
  red: { label: "红色", hex: "#E54A45" },
  orange: { label: "橙色", hex: "#D77118" },
  yellow: { label: "黄色", hex: "#B58A08" },
  green: { label: "绿色", hex: "#288A50" },
  blue: { label: "蓝色", hex: "#3182E6" },
  purple: { label: "紫色", hex: "#9465DD" },
  pink: { label: "粉色", hex: "#D4538D" },
} as const;

export const folderColorSchema = z.enum([
  "default",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
]);
export type FolderColor = z.infer<typeof folderColorSchema>;

export const folderSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(80),
  color: folderColorSchema.exclude(["default"]).optional(),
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
export type RecordDraft = Omit<
  VaultRecord,
  "id" | "revision" | "deletedAt" | "modifiedAt"
>;
export type VaultScope = "all" | "favorites" | "trash" | `folder:${string}`;
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** 匹配 "协议://..." 形式（如 https://、ftp://）的网址前缀。 */
const EXPLICIT_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;

/**
 * 把账号网址规范化为可直接跳转的 http(s) 链接。
 * 为空、无法解析或非 http(s) 协议（如 javascript:、ftp:）时返回 null。
 */
export function websiteHref(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  // "协议://..." 形式尊重原协议并校验；其余情况尝试补全 https://（如 example.com、localhost:3000）
  const candidates = EXPLICIT_SCHEME.test(raw)
    ? [raw]
    : [raw, `https://${raw}`];
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.href;
      }
    } catch {
      // 解析失败则继续尝试补全协议，仍失败则视为无网址
    }
  }
  return null;
}

export function selectRecords(
  data: VaultData,
  scope: VaultScope,
  query: string,
): VaultRecord[] {
  const search = query.trim().toLocaleLowerCase();
  const records = data.records.filter((record) => {
    if ((record.deletedAt !== null) !== (scope === "trash")) return false;
    if (scope === "favorites" && !record.favorite) return false;
    if (scope.startsWith("folder:") && record.folderId !== scope.slice(7))
      return false;
    return [record.name, record.username, record.website].some((value) =>
      value.toLocaleLowerCase().includes(search),
    );
  });
  return records.sort(
    (a, b) =>
      (b.modifiedAt ?? b.deletedAt ?? -1) - (a.modifiedAt ?? a.deletedAt ?? -1),
  );
}

export function withoutFolder(
  data: VaultData,
  id: string,
  now = Date.now(),
): VaultData {
  return {
    folders: data.folders.filter((folder) => folder.id !== id),
    records: data.records.map((record) =>
      record.folderId === id
        ? {
            ...record,
            folderId: null,
            revision: record.revision + 1,
            modifiedAt: now,
          }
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
