import type { VaultData } from "../../core/domain/vault";

export const DEMO_MASTER = "demo-master-2026";
export const DEMO_RECOVERY = "DEMO-RECOVERY-2026-KEYORA";
export const DEMO_OTP = "123456";
export type Scenario =
  | "normal"
  | "offline"
  | "conflict"
  | "expired-otp"
  | "rate-limit"
  | "copy-failed"
  | "wrong-recovery"
  | "corrupt-backup"
  | "load-failed"
  | "slow";
export const SCENARIOS = [
  { value: "normal", label: "正常体验" },
  { value: "offline", label: "断网 / 保存失败" },
  { value: "conflict", label: "另一设备修改冲突" },
  { value: "expired-otp", label: "验证码过期" },
  { value: "rate-limit", label: "请求频率受限" },
  { value: "copy-failed", label: "剪贴板权限被拒绝" },
  { value: "wrong-recovery", label: "恢复密钥错误" },
  { value: "corrupt-backup", label: "备份损坏" },
  { value: "load-failed", label: "密码库加载失败" },
  { value: "slow", label: "延迟保存 / 锁定竞态" },
] satisfies { value: Scenario; label: string }[];

export function createDemoData(): VaultData {
  return {
    folders: [
      { id: "personal", name: "个人" },
      { id: "work", name: "工作" },
    ],
    records: [
      {
        id: "mail",
        name: "个人邮箱",
        username: "lin@example.com",
        website: "https://mail.example.com",
        password: "Demo-mail-only!",
        notes: "日常通信使用的示例账号。",
        folderId: "personal",
        favorite: true,
        revision: 1,
        deletedAt: null,
      },
      {
        id: "studio",
        name: "设计工作室",
        username: "lin.studio@example.com",
        website: "https://studio.example.com",
        password: "Demo-studio-only!",
        notes: "团队工作空间，仅供演示。",
        folderId: "work",
        favorite: true,
        revision: 1,
        deletedAt: null,
      },
      {
        id: "reading",
        name: "阅读清单",
        username: "lin.reader",
        website: "https://reading.example.com",
        password: "Demo-reading-only!",
        notes: "",
        folderId: "personal",
        favorite: false,
        revision: 1,
        deletedAt: null,
      },
      {
        id: "code",
        name: "代码托管",
        username: "lin.dev",
        website: "https://code.example.com",
        password: "Demo-code-only!",
        notes: "侧项目的示例账户。",
        folderId: "work",
        favorite: false,
        revision: 1,
        deletedAt: null,
      },
      {
        id: "cloud",
        name: "云服务",
        username: "lin.cloud@example.com",
        website: "https://cloud.example.com",
        password: "Demo-cloud-only!",
        notes: "",
        folderId: "work",
        favorite: false,
        revision: 1,
        deletedAt: null,
      },
      {
        id: "archive",
        name: "旧论坛",
        username: "lin.old",
        website: "https://forum.example.com",
        password: "Demo-forum-only!",
        notes: "可在回收站中恢复。",
        folderId: null,
        favorite: false,
        revision: 1,
        deletedAt: Date.now() - 3 * 86400000,
      },
    ],
  };
}
