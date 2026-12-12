import type { AdminLogCategory, AdminLogLevel } from "../../../contracts/admin";

export function formatDateTime(timestamp: number | null | undefined): string {
  if (timestamp === null || timestamp === undefined) return "—";
  return new Date(timestamp).toLocaleString("zh-CN", { hour12: false });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const LOG_LEVEL_LABELS: Record<AdminLogLevel, string> = {
  info: "信息",
  warn: "警告",
  error: "错误",
};

export const LOG_CATEGORY_LABELS: Record<AdminLogCategory, string> = {
  http: "HTTP",
  auth: "认证",
  email: "邮件",
  cron: "定时任务",
  admin: "管理",
  error: "异常",
};

export function formatLogTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
