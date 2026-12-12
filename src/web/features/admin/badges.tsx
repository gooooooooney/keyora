import type { ReactNode } from "react";
import type {
  AdminLogCategory,
  AdminLogEntry,
  AdminLogLevel,
  AdminUserSummary,
} from "../../../contracts/admin";
import { cn } from "../../ui/cn";
import { LOG_LEVEL_LABELS } from "./format";

const tones = {
  neutral: "border-border bg-muted/60 text-muted-foreground",
  info: "border-sky-500/25 bg-sky-500/8 text-sky-800 dark:text-sky-300",
  success:
    "border-emerald-500/25 bg-emerald-500/8 text-emerald-800 dark:text-emerald-300",
  warning:
    "border-amber-500/30 bg-amber-500/8 text-amber-800 dark:text-amber-300",
  danger: "border-red-500/25 bg-red-500/8 text-red-800 dark:text-red-300",
};

const levelTones = { info: "info", warn: "warning", error: "danger" } as const;

function Badge({
  children,
  tone = "neutral",
  dot = false,
  mono = false,
}: {
  children: ReactNode;
  tone?: keyof typeof tones;
  dot?: boolean;
  mono?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-xs leading-4 whitespace-nowrap",
        tones[tone],
        mono && "font-mono tabular-nums",
      )}
    >
      {dot && (
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full bg-current"
        />
      )}
      {children}
    </span>
  );
}

export function LevelBadge({ level }: { level: AdminLogLevel }) {
  return (
    <Badge tone={levelTones[level]} dot>
      {LOG_LEVEL_LABELS[level]}
    </Badge>
  );
}

export function StatusCodeBadge({ status }: { status: number }) {
  const family = Math.floor(status / 100);
  const tone =
    family === 2
      ? "success"
      : family === 4
        ? "warning"
        : family === 5
          ? "danger"
          : "neutral";
  return (
    <Badge tone={tone} mono dot>
      {status}
    </Badge>
  );
}

export function MethodBadge({ method }: { method: string }) {
  return <Badge mono>{method}</Badge>;
}

export function CategoryBadge({ category }: { category: AdminLogCategory }) {
  return <Badge mono>{category.toUpperCase()}</Badge>;
}

export function LogStatusBadge({ entry }: { entry: AdminLogEntry }) {
  return entry.category === "http" && entry.status !== null ? (
    <StatusCodeBadge status={entry.status} />
  ) : (
    <LevelBadge level={entry.level} />
  );
}

export function UserStatusBadge({
  active,
  pendingDeletionAt,
}: Pick<AdminUserSummary, "active" | "pendingDeletionAt">) {
  if (pendingDeletionAt !== null)
    return (
      <Badge tone="danger" dot>
        待注销
      </Badge>
    );
  return (
    <Badge tone={active ? "success" : "neutral"} dot>
      {active ? "启用中" : "已禁用"}
    </Badge>
  );
}
