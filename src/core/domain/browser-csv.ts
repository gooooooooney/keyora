import type { z } from "zod";
import { recordSchema } from "./vault";

export const MAX_BROWSER_CSV_BYTES = 8 * 1024 * 1024;
export const MAX_BROWSER_CSV_RECORDS = 5000;

export const browserCredentialSchema = recordSchema
  .pick({
    name: true,
    website: true,
    username: true,
    password: true,
    notes: true,
  })
  .strict();
type BrowserCredential = z.infer<typeof browserCredentialSchema>;

function* csvRows(csv: string): Generator<string[]> {
  const unquoted = /[^",\r\n]*/y;
  let row: string[] = [];
  let rowNumber = 1;
  let offset = csv.startsWith("\uFEFF") ? 1 : 0;
  const malformed = () =>
    new Error(`第 ${rowNumber} 条 CSV 记录的引号格式有误。`);
  while (offset < csv.length || row.length > 0) {
    if (csv[offset] === '"') {
      const start = ++offset;
      let end = csv.indexOf('"', start);
      while (end !== -1 && csv[end + 1] === '"')
        end = csv.indexOf('"', end + 2);
      if (end === -1) throw malformed();
      row.push(csv.slice(start, end).replaceAll('""', '"'));
      offset = end + 1;
    } else {
      unquoted.lastIndex = offset;
      row.push(unquoted.exec(csv)?.[0] ?? "");
      offset = unquoted.lastIndex;
    }

    const separator = csv[offset];
    if (separator === ",") {
      offset++;
      continue;
    }
    if (separator === "\r" && csv[offset + 1] === "\n") offset++;
    else if (
      separator !== undefined &&
      separator !== "\n" &&
      separator !== "\r"
    )
      throw malformed();
    offset++;
    yield row;
    rowNumber++;
    row = [];
  }
}

const fieldLabels = {
  name: "名称",
  website: "网址",
  username: "用户名",
  password: "密码",
  notes: "备注",
} satisfies Record<keyof BrowserCredential, string>;

export function previewBrowserCsv(csv: string) {
  const rows = csvRows(csv);
  const first = rows.next();
  const headers = first.done
    ? []
    : first.value.map((header) => header.trim().toLowerCase());
  const url = headers.indexOf("url");
  const username = headers.indexOf("username");
  const password = headers.indexOf("password");
  const name = headers.findIndex(
    (header) => header === "name" || header === "title",
  );
  const notes = headers.findIndex(
    (header) => header === "note" || header === "notes",
  );
  if (
    Math.min(url, username, password) < 0 ||
    new Set(headers).size !== headers.length
  )
    throw new Error("CSV 表头必须包含唯一的 url、username 和 password 列。");

  const credentials: BrowserCredential[] = [];
  const issues: { record: number; reasons: string[] }[] = [];
  let rowNumber = 1;
  for (const row of rows) {
    rowNumber++;
    if (row.length === 1 && row[0] === "") continue;
    if (credentials.length + issues.length === MAX_BROWSER_CSV_RECORDS)
      throw new Error("每个 CSV 最多预览 5000 条账号，请拆分文件后重试。");
    if (row.length !== headers.length) {
      issues.push({
        record: rowNumber,
        reasons: [`有 ${row.length} 列，表头要求 ${headers.length} 列`],
      });
      continue;
    }

    const website = row[url].trim();
    const credential = browserCredentialSchema.safeParse({
      name: row[name]?.trim() || website.slice(0, 200),
      website,
      username: row[username],
      password: row[password],
      notes: row[notes] ?? "",
    });
    const reasons: string[] = [];
    if (!website) reasons.push("缺少网址");
    if (!row[password]) reasons.push("缺少密码");
    if (!credential.success) {
      for (const issue of credential.error.issues) {
        for (const [field, label] of Object.entries(fieldLabels)) {
          if (issue.path[0] === field && issue.code === "too_big")
            reasons.push(`${label}超过 ${issue.maximum} 个字符`);
        }
      }
      if (!reasons.length) reasons.push("字段格式不符合要求");
    }

    if (reasons.length) issues.push({ record: rowNumber, reasons });
    else if (credential.success) credentials.push(credential.data);
  }
  if (credentials.length + issues.length === 0)
    throw new Error("CSV 中没有账号记录。");
  return { credentials, issues };
}
