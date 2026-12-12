import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AdminLogEntry } from "../../../contracts/admin";
import { Button } from "../../ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "../../ui/drawer";
import { CategoryBadge, LogStatusBadge, MethodBadge } from "./badges";
import { formatDateTime } from "./format";

function CopyButton({ label, value }: { label: string; value: string }) {
  const [feedback, setFeedback] = useState<"copied" | "error" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("copied");
    } catch {
      setFeedback("error");
    }
    timer.current = setTimeout(() => setFeedback(null), 1500);
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void copy()}
      aria-live="polite"
    >
      {feedback === "copied" ? (
        <Check aria-hidden="true" />
      ) : (
        <Copy aria-hidden="true" />
      )}
      {feedback === "copied"
        ? "已复制"
        : feedback === "error"
          ? "复制失败，请重试"
          : label}
    </Button>
  );
}

export function LogInspector({
  entry,
  onClose,
}: {
  entry: AdminLogEntry | null;
  onClose: () => void;
}) {
  const metadata = entry
    ? [
        { label: "事件", value: entry.event },
        { label: "消息", value: entry.message },
        { label: "方法", value: entry.method },
        { label: "路径", value: entry.path },
        { label: "状态码", value: entry.status },
        {
          label: "耗时",
          value: entry.durationMs === null ? null : `${entry.durationMs} ms`,
        },
        { label: "操作者", value: entry.actorEmail },
        { label: "目标邮箱", value: entry.targetEmail },
        { label: "IP", value: entry.ip },
        { label: "User-Agent", value: entry.userAgent },
      ]
    : [];
  const detail =
    typeof entry?.detail === "string"
      ? entry.detail
      : JSON.stringify(entry?.detail ?? null, null, 2);

  return (
    <Drawer
      swipeDirection="right"
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawerContent className="h-dvh w-full border-border bg-background sm:max-w-xl">
        {entry && (
          <>
            <DrawerHeader className="gap-2 border-b border-border/70 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <LogStatusBadge entry={entry} />
                  <CategoryBadge category={entry.category} />
                  {entry.method && <MethodBadge method={entry.method} />}
                </div>
                <div className="flex items-center gap-2">
                  <CopyButton
                    key={entry.id}
                    label="复制 JSON"
                    value={JSON.stringify(entry, null, 2)}
                  />
                  <DrawerClose
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="关闭日志详情"
                      />
                    }
                  >
                    <X aria-hidden="true" />
                  </DrawerClose>
                </div>
              </div>
              <DrawerTitle className="font-mono text-lg font-semibold wrap-anywhere">
                {entry.path ?? entry.event}
              </DrawerTitle>
              <DrawerDescription className="font-mono text-xs tabular-nums">
                {formatDateTime(entry.createdAt)}
              </DrawerDescription>
            </DrawerHeader>
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-5">
              <section aria-labelledby="log-metadata">
                <h2 id="log-metadata" className="pb-2">
                  元数据
                </h2>
                <dl className="m-0 divide-y divide-border/60 rounded-lg border border-border/80">
                  {metadata.map(
                    ({ label, value }) =>
                      value !== null && (
                        <div
                          className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 px-3 py-2 text-xs"
                          key={label}
                        >
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="m-0 font-mono wrap-anywhere">
                            {value}
                          </dd>
                        </div>
                      ),
                  )}
                </dl>
              </section>
              <section aria-labelledby="log-detail">
                <div className="flex items-center justify-between gap-2 pb-2">
                  <h2 id="log-detail">脱敏详情</h2>
                  <CopyButton key={entry.id} label="复制详情" value={detail} />
                </div>
                <pre className="m-0 max-h-80 overflow-auto rounded-lg border border-border/80 bg-muted/50 p-3.5 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
                  {detail}
                </pre>
              </section>
            </div>
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}
