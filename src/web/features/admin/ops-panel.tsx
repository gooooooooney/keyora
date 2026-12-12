import { useQuery } from "@tanstack/react-query";
import { Clock3, Mail, Play, Shield, TimerReset, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import {
  clearAdminRateLimit,
  getAdminLogs,
  getAdminOverview,
  getAdminRateLimits,
  purgeAdminLogs,
  runAdminCronNow,
} from "../../../adapters/http/admin/client";
import type { AdminRateLimitItem } from "../../../contracts/admin";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { LoadingState } from "../../ui/loading-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../ui/table";
import { LevelBadge } from "./badges";
import { Feedback, RefreshButton } from "./feedback";
import { formatDateTime, formatLogTime } from "./format";

const panelClass =
  "min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-xs";
const headerClass =
  "flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-4 py-3";
const emailColumns = ["时间", "级别", "目标邮箱", "发送结果"];

export function OpsPanel() {
  const scope = useId();
  const limits = useQuery({
    queryKey: ["admin", scope, "rateLimits"],
    queryFn: getAdminRateLimits,
    gcTime: 0,
    retry: false,
  });
  const email = useQuery({
    queryKey: ["admin", scope, "email"],
    queryFn: () => getAdminLogs({ category: "email", limit: 20 }),
    gcTime: 0,
    retry: false,
  });
  const overview = useQuery({
    queryKey: ["admin", scope, "overview"],
    queryFn: getAdminOverview,
    gcTime: 0,
    retry: false,
  });
  const [feedback, setFeedback] = useState<{
    message: string;
    error?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  async function run(label: string, action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      setFeedback({ message: await action() });
    } catch (error) {
      setFeedback({
        message:
          error instanceof Error ? error.message : `${label}失败，请重试。`,
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  function clearRateLimit(item?: AdminRateLimitItem) {
    void run("解除限流", async () => {
      const result = await clearAdminRateLimit(
        item ? { key: item.key } : { all: true },
      );
      await limits.refetch();
      return item
        ? `已解除限流「${item.key}」。`
        : `已清空全部 ${result.cleared} 条限流记录。`;
    });
  }

  function runCron() {
    void run("执行维护任务", async () => {
      const result = await runAdminCronNow();
      await Promise.all([email.refetch(), overview.refetch()]);
      return `维护任务已执行（${formatDateTime(result.ranAt)}），清理日志 ${result.logs.totalDeleted} 条。`;
    });
  }

  function purgeLogs(mode: "expired" | "all") {
    setConfirmClearLogs(false);
    void run("清理日志", async () => {
      const result = await purgeAdminLogs(mode);
      await Promise.all([email.refetch(), overview.refetch()]);
      return mode === "all"
        ? `已清空全部 ${result.totalDeleted} 条管理日志。`
        : `已删除 ${result.totalDeleted} 条日志（按保留期 ${result.deletedByAge} 条，按上限 ${result.deletedByCap} 条）。`;
    });
  }

  const rateLimits = limits.data?.items;
  const emailLogs = email.data?.items;
  const lastCron = overview.data?.logs;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {feedback && (
        <Feedback error={feedback.error}>{feedback.message}</Feedback>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section aria-labelledby="ops-limits" className={panelClass}>
          <header className={headerClass}>
            <div className="flex flex-wrap items-center gap-2">
              <Shield
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <h2 id="ops-limits">生效中的限流</h2>
              {rateLimits && (
                <span className="rounded-md border border-border px-1.5 font-mono text-xs text-muted-foreground tabular-nums">
                  {rateLimits.length} 条
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <RefreshButton
                busy={limits.isFetching || busy}
                onClick={() => void limits.refetch()}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || limits.isFetching || !rateLimits?.length}
                onClick={() => clearRateLimit()}
              >
                全部清空
              </Button>
            </div>
          </header>
          {limits.isPending && <LoadingState label="正在加载限流记录…" />}
          {limits.error && (
            <div className="p-3">
              <Feedback error>{limits.error.message}</Feedback>
            </div>
          )}
          {rateLimits?.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              当前没有生效中的限流记录
            </p>
          )}
          {rateLimits && rateLimits.length > 0 && (
            <ul
              className="m-0 list-none divide-y divide-border/70 p-0"
              aria-busy={limits.isFetching}
            >
              {rateLimits.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="flex min-w-0 flex-col gap-0.5 font-mono text-xs tabular-nums">
                    <code className="truncate text-foreground" title={item.key}>
                      {item.key}
                    </code>
                    <span className="text-muted-foreground">
                      {item.count} 次 · {formatDateTime(item.resetAt)} 重置
                    </span>
                  </div>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => clearRateLimit(item)}
                    aria-label={`解除限流 ${item.key}`}
                  >
                    解除
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="ops-maintenance" className={panelClass}>
          <header className={headerClass}>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Clock3
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <h2 id="ops-maintenance">定时维护与日志清理</h2>
              </div>
              <p className="text-xs text-muted-foreground">
                每小时执行维护任务。日志保留 14 天，最多 20,000 条。
              </p>
            </div>
          </header>
          <ul className="m-0 list-none divide-y divide-border/70 p-0">
            <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="grid gap-1">
                <h3>定时维护</h3>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>
                    最近执行{" "}
                    <time className="font-mono tabular-nums">
                      {formatDateTime(lastCron?.lastCronAt)}
                    </time>
                  </span>
                  {lastCron?.lastCronStatus && (
                    <LevelBadge level={lastCron.lastCronStatus} />
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={runCron}
              >
                <Play aria-hidden="true" />
                立即执行维护任务
              </Button>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="grid gap-1">
                <h3>日志保留</h3>
                <p className="text-xs text-muted-foreground">
                  按保留期限与条数上限清理。
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => purgeLogs("expired")}
              >
                <TimerReset aria-hidden="true" />
                清理过期日志
              </Button>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="grid gap-1">
                <h3>删除全部日志</h3>
                <p className="text-xs text-muted-foreground">
                  永久删除系统日志与审计记录。
                </p>
              </div>
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => setConfirmClearLogs(true)}
              >
                <Trash2 aria-hidden="true" />
                清空全部日志
              </Button>
            </li>
          </ul>
        </section>
      </div>

      <section aria-labelledby="ops-email" className={panelClass}>
        <header className={headerClass}>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Mail
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <h2 id="ops-email">最近邮件发送记录</h2>
            </div>
            <p className="text-xs text-muted-foreground">
              最近 20 条发送日志。
            </p>
          </div>
          <RefreshButton
            busy={email.isFetching || busy}
            onClick={() => void email.refetch()}
          />
        </header>
        {email.isPending && <LoadingState label="正在加载邮件日志…" />}
        {email.error && (
          <div className="p-3">
            <Feedback error>{email.error.message}</Feedback>
          </div>
        )}
        {emailLogs?.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            暂无邮件发送记录
          </p>
        )}
        {emailLogs && emailLogs.length > 0 && (
          <Table
            aria-label="邮件发送日志"
            aria-busy={email.isFetching}
            className="min-w-[600px] border-collapse"
          >
            <TableHeader className="bg-muted/30">
              <TableRow className="hover:bg-transparent">
                {emailColumns.map((label) => (
                  <TableHead
                    key={label}
                    scope="col"
                    className="h-9 px-3 text-xs text-muted-foreground first:pl-4"
                  >
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {emailLogs.map((entry) => (
                <TableRow key={entry.id} className="h-10">
                  <TableCell
                    title={formatDateTime(entry.createdAt)}
                    className="px-3 pl-4 font-mono text-xs text-muted-foreground tabular-nums"
                  >
                    {formatLogTime(entry.createdAt)}
                  </TableCell>
                  <TableCell className="px-3">
                    <LevelBadge level={entry.level} />
                  </TableCell>
                  <TableCell
                    className="max-w-64 truncate px-3 font-mono text-xs"
                    title={entry.targetEmail ?? undefined}
                  >
                    {entry.targetEmail ?? "—"}
                  </TableCell>
                  <TableCell className="px-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span>{entry.message}</span>
                      <code className="text-xs text-muted-foreground">
                        {entry.event}
                      </code>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <Dialog open={confirmClearLogs} onOpenChange={setConfirmClearLogs}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>清空全部管理日志</DialogTitle>
            <DialogDescription>
              将删除所有系统日志（包括审计记录），此操作无法恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              取消
            </DialogClose>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => purgeLogs("all")}
            >
              确认清空
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
