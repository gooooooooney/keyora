import { useQuery } from "@tanstack/react-query";
import {
  createColumnHelper,
  flexRender,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  type LucideIcon,
  RotateCcw,
  Search,
  Terminal,
  Users,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  getAdminLogs,
  getAdminOverview,
} from "../../../adapters/http/admin/client";
import {
  type AdminLogCategory,
  type AdminLogEntry,
  type AdminLogLevel,
  type AdminOverview,
  logCategorySchema,
  logLevelSchema,
} from "../../../contracts/admin";
import { Button } from "../../ui/button";
import { cn } from "../../ui/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Input } from "../../ui/input";
import { Skeleton } from "../../ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../ui/table";
import { CategoryBadge, LogStatusBadge, MethodBadge } from "./badges";
import { Feedback, RefreshButton } from "./feedback";
import {
  formatBytes,
  formatDateTime,
  formatLogTime,
  LOG_CATEGORY_LABELS,
  LOG_LEVEL_LABELS,
} from "./format";
import { LogInspector } from "./log-inspector";

const PAGE_SIZE = 50;
const AUTO_REFRESH_MS = 10_000;
const TIME_RANGES = ["15m", "1h", "24h", "14d"] as const;
const MINUTE = 60_000;
const RANGE_MS = {
  "15m": 15 * MINUTE,
  "1h": 60 * MINUTE,
  "24h": 1440 * MINUTE,
  "14d": 14 * 1440 * MINUTE,
};
const LEVELS = ["all", ...logLevelSchema.options] as const;
const CATEGORIES = ["all", ...logCategorySchema.options] as const;
const amberText = "text-amber-800 dark:text-amber-300";
const redText = "text-red-800 dark:text-red-300";
const emptyLogs: AdminLogEntry[] = [];

function Metric({
  label,
  icon: Icon,
  value,
  children,
}: {
  label: string;
  icon: LucideIcon;
  value?: string | number;
  children?: ReactNode;
}) {
  return (
    <div className="grid auto-rows-min gap-1.5 rounded-xl border border-border bg-card px-3.5 py-3 shadow-xs">
      <div className="flex items-center justify-between gap-2 text-sm font-medium">
        {label}
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      </div>
      <div className="text-2xl leading-tight font-semibold tracking-tight tabular-nums">
        {value ?? <Skeleton className="my-1 h-5 w-16" />}
      </div>
      <div className="text-xs text-muted-foreground tabular-nums">
        {children ?? <Skeleton className="my-0.5 h-3 w-32 max-w-full" />}
      </div>
    </div>
  );
}

function Metrics({
  overview,
  error,
}: {
  overview?: AdminOverview;
  error: Error | null;
}) {
  return (
    <section aria-label="运行概览" className="flex flex-col gap-3">
      {error && <Feedback error>{error.message}</Feedback>}
      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        aria-busy={!overview && !error}
      >
        <Metric
          label="受邀用户"
          icon={Users}
          value={
            overview
              ? `${overview.users.active} / ${overview.users.total}`
              : error
                ? "—"
                : undefined
          }
        >
          {overview
            ? `禁用 ${overview.users.disabled} · 待注销 ${overview.users.pendingDeletion} · 已建库 ${overview.users.withVault}`
            : error
              ? "数据不可用"
              : undefined}
        </Metric>
        <Metric
          label="活跃会话"
          icon={Activity}
          value={overview?.sessions.active ?? (error ? "—" : undefined)}
        >
          {overview ? (
            <span
              className={cn(overview.rateLimits.activeCount > 0 && amberText)}
            >
              生效限流 {overview.rateLimits.activeCount} 条
            </span>
          ) : error ? (
            "数据不可用"
          ) : undefined}
        </Metric>
        <Metric
          label="加密库元数据"
          icon={Database}
          value={overview?.vault.totalObjects ?? (error ? "—" : undefined)}
        >
          {overview
            ? `${formatBytes(overview.vault.totalCiphertextBytes)} · 端到端加密不可读`
            : error
              ? "数据不可用"
              : undefined}
        </Metric>
        <Metric
          label="24h 请求与异常"
          icon={Terminal}
          value={overview?.logs.last24hRequests ?? (error ? "—" : undefined)}
        >
          {overview ? (
            <>
              <span className={cn(overview.logs.last24hErrors > 0 && redText)}>
                错误 {overview.logs.last24hErrors}
              </span>{" "}
              · 警告 {overview.logs.last24hWarnings} · 累计{" "}
              {overview.logs.total} 条
            </>
          ) : error ? (
            "数据不可用"
          ) : undefined}
        </Metric>
      </div>
    </section>
  );
}

function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
  render,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  render: (value: T) => ReactNode;
}) {
  return (
    <fieldset
      aria-label={label}
      className="inline-flex w-fit items-center gap-0.5 rounded-lg border border-border/60 bg-muted p-0.5"
    >
      {options.map((option) => (
        <Button
          key={option}
          type="button"
          size="xs"
          variant="ghost"
          aria-pressed={option === value}
          className="h-6 px-2 text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs dark:aria-pressed:bg-background"
          onClick={() => onChange(option)}
        >
          {render(option)}
        </Button>
      ))}
    </fieldset>
  );
}

const features = tableFeatures({});
const column = createColumnHelper<typeof features, AdminLogEntry>();
const columns = column.columns([
  column.accessor("createdAt", {
    header: "时间",
    cell: ({ getValue }) => (
      <time
        title={formatDateTime(getValue())}
        dateTime={new Date(getValue()).toISOString()}
        className="font-mono text-xs text-muted-foreground tabular-nums"
      >
        {formatLogTime(getValue())}
      </time>
    ),
  }),
  column.display({
    id: "status",
    header: "状态",
    cell: ({ row }) => <LogStatusBadge entry={row.original} />,
  }),
  column.accessor("category", {
    header: "分类",
    cell: ({ getValue }) => <CategoryBadge category={getValue()} />,
  }),
  column.display({
    id: "event",
    header: "请求 / 事件",
    cell: ({ row }) => {
      const {
        category,
        method,
        path,
        message,
        event,
        actorEmail,
        targetEmail,
      } = row.original;
      if (category === "http" && method && path) {
        return (
          <>
            <MethodBadge method={method} />
            <code
              className="truncate font-mono text-xs text-foreground"
              title={path}
            >
              {path}
            </code>
          </>
        );
      }
      const email = targetEmail ?? actorEmail;
      return (
        <>
          <span className="min-w-0 truncate" title={message}>
            {message}
          </span>
          <code
            className="max-w-[38%] shrink-0 truncate text-xs text-muted-foreground"
            title={event}
          >
            {event}
          </code>
          {email && (
            <span
              title={email}
              className="max-w-[32%] shrink-0 truncate rounded border border-border bg-muted/50 px-1.5 font-mono text-xs text-muted-foreground"
            >
              {email}
            </span>
          )}
        </>
      );
    },
  }),
  column.accessor("durationMs", {
    header: "耗时",
    cell: ({ getValue }) => {
      const ms = getValue();
      return (
        <span
          className={cn(
            "font-mono text-xs tabular-nums",
            ms !== null && ms >= 500 ? amberText : "text-muted-foreground",
          )}
        >
          {ms === null ? "—" : `${ms} ms`}
        </span>
      );
    },
  }),
]);

const widths: Record<string, string> = {
  createdAt: "w-37",
  status: "w-19",
  category: "w-21",
  durationMs: "w-24 text-right",
};

export function OverviewAndLogs() {
  const scope = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const rowButtons = useRef(new Map<string, HTMLButtonElement>());
  const [level, setLevel] = useState<"all" | AdminLogLevel>("all");
  const [category, setCategory] = useState<"all" | AdminLogCategory>("all");
  const [timeRange, setTimeRange] =
    useState<(typeof TIME_RANGES)[number]>("14d");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [live, setLive] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminLogEntry | null>(null);
  const pollInterval = live ? AUTO_REFRESH_MS : false;
  const overview = useQuery({
    queryKey: ["admin", scope, "overview"],
    queryFn: getAdminOverview,
    gcTime: 0,
    retry: false,
    refetchInterval: pollInterval,
  });
  const logs = useQuery({
    queryKey: [
      "admin",
      scope,
      "logs",
      level,
      category,
      timeRange,
      search,
      offset,
    ],
    queryFn: () =>
      getAdminLogs({
        level: level === "all" ? undefined : level,
        category: category === "all" ? undefined : category,
        search: search || undefined,
        since: Math.max(0, Date.now() - RANGE_MS[timeRange]),
        limit: PAGE_SIZE,
        offset,
      }),
    gcTime: 0,
    retry: false,
    refetchInterval: pollInterval,
  });
  const entries = logs.data?.items ?? emptyLogs;
  const total = logs.data?.total ?? 0;
  const table = useTable({
    features,
    columns,
    data: entries,
    getRowId: (entry) => entry.id,
  });

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const timer = setTimeout(() => {
      setSearch(trimmed);
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  useEffect(() => {
    if (logs.data && offset > 0 && offset >= logs.data.total) {
      setOffset(
        Math.max(0, Math.floor((logs.data.total - 1) / PAGE_SIZE) * PAGE_SIZE),
      );
    }
  }, [logs.data, offset]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        selected ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        target.isContentEditable ||
        target.closest(
          'input, textarea, select, [role="menu"], [role="dialog"], [role="tablist"]',
        )
      )
        return;
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (target.closest("button, a") && !target.closest("[data-log-entry]"))
        return;
      const index = entries.findIndex(({ id }) => id === focusedId);
      if (event.key === "Enter" && !target.closest("[data-log-entry]")) {
        const entry = entries[Math.max(0, index)];
        if (entry) {
          event.preventDefault();
          rowButtons.current.get(entry.id)?.focus({ preventScroll: true });
          setSelected(entry);
        }
      }
      const down = event.key === "ArrowDown" || event.key === "j";
      const up = event.key === "ArrowUp" || event.key === "k";
      if (entries.length === 0 || (!down && !up)) return;
      event.preventDefault();
      const next =
        index < 0
          ? down
            ? 0
            : entries.length - 1
          : Math.min(entries.length - 1, Math.max(0, index + (down ? 1 : -1)));
      const entry = entries[next];
      if (entry) rowButtons.current.get(entry.id)?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [entries, focusedId, selected]);

  function reset() {
    setSearchInput("");
    setSearch("");
    setLevel("all");
    setCategory("all");
    setTimeRange("14d");
    setOffset(0);
  }

  const filtered =
    level !== "all" ||
    category !== "all" ||
    searchInput.trim() !== "" ||
    timeRange !== "14d";
  const errors = entries.filter(({ level }) => level === "error").length;
  const warnings = entries.filter(({ level }) => level === "warn").length;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Metrics overview={overview.data} error={overview.error} />
      <section
        aria-labelledby="system-logs"
        className="overflow-hidden rounded-xl border border-border bg-card shadow-xs"
      >
        <div className="flex flex-col gap-2.5 border-b border-border/70 bg-muted/20 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="system-logs">系统日志</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={live}
                className={cn(
                  live && "border-emerald-600/50 dark:border-emerald-400/45",
                )}
                onClick={() => {
                  if (!live && offset > 0) setOffset(0);
                  setLive(!live);
                }}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 rounded-full",
                    live
                      ? "bg-emerald-500 motion-safe:animate-pulse"
                      : "bg-muted-foreground/60",
                  )}
                />
                {live ? "实时 10s" : "实时追踪"}
              </Button>
              <RefreshButton
                label="手动刷新"
                busy={overview.isFetching || logs.isFetching}
                onClick={() => {
                  void overview.refetch();
                  void logs.refetch();
                }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <form
              className="relative min-w-0 grow basis-60 lg:max-w-80"
              onSubmit={(event) => {
                event.preventDefault();
                setSearch(searchInput.trim());
                setOffset(0);
              }}
            >
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                ref={searchRef}
                type="text"
                aria-label="搜索日志"
                placeholder="搜索事件、路径或邮箱…"
                className="h-8 pr-9 pl-8"
                maxLength={200}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              {searchInput ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="清空搜索"
                  className="absolute top-0.5 right-0.5"
                  onClick={() => {
                    setSearchInput("");
                    setSearch("");
                    setOffset(0);
                    searchRef.current?.focus();
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              ) : (
                <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border bg-muted px-1.5 text-muted-foreground">
                  /
                </kbd>
              )}
            </form>
            <Segments
              label="按级别筛选"
              options={LEVELS}
              value={level}
              onChange={(value) => {
                setLevel(value);
                setOffset(0);
              }}
              render={(value) => (
                <>
                  {(value === "warn" || value === "error") && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 rounded-full",
                        value === "warn" ? "bg-amber-500" : "bg-red-500",
                      )}
                    />
                  )}
                  {value === "all" ? "全部" : LOG_LEVEL_LABELS[value]}
                </>
              )}
            />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button type="button" variant="outline" size="sm" />}
              >
                分类：
                {category === "all" ? "全部" : LOG_CATEGORY_LABELS[category]}
                <ChevronDown aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuRadioGroup
                  value={category}
                  onValueChange={(value) => {
                    const next = CATEGORIES.find((option) => option === value);
                    if (next) {
                      setCategory(next);
                      setOffset(0);
                    }
                  }}
                >
                  {CATEGORIES.map((value) => (
                    <DropdownMenuRadioItem
                      key={value}
                      value={value}
                      closeOnClick
                    >
                      {value === "all"
                        ? "全部分类"
                        : LOG_CATEGORY_LABELS[value]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Segments
              label="按时间范围筛选"
              options={TIME_RANGES}
              value={timeRange}
              onChange={(value) => {
                setTimeRange(value);
                setOffset(0);
              }}
              render={(value) => <span className="font-mono">{value}</span>}
            />
            {filtered && (
              <Button type="button" size="sm" variant="ghost" onClick={reset}>
                <RotateCcw aria-hidden="true" />
                重置
              </Button>
            )}
          </div>
        </div>
        {logs.error && (
          <div className="px-4 py-3">
            <Feedback error>{logs.error.message}</Feedback>
          </div>
        )}
        <Table
          aria-label="系统日志记录"
          aria-busy={logs.isFetching}
          className="min-w-[640px] table-fixed border-collapse"
        >
          <TableHeader className="bg-muted/30">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    scope="col"
                    className={cn(
                      "h-9 px-3 text-xs text-muted-foreground first:pl-4 last:pr-4",
                      widths[header.column.id],
                    )}
                  >
                    {flexRender(
                      header.column.columnDef.header,
                      header.getContext(),
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {logs.isPending &&
              ["a", "b", "c", "d", "e", "f"].map((key) => (
                <TableRow
                  key={key}
                  aria-hidden="true"
                  className="h-10 hover:bg-transparent"
                >
                  {columns.map(({ id }) => (
                    <TableCell key={id} className="px-3 first:pl-4">
                      <Skeleton className="h-3 w-3/4" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            {table.getRowModel().rows.map((row, index) => (
              <TableRow
                key={row.id}
                onClick={() => {
                  rowButtons.current
                    .get(row.id)
                    ?.focus({ preventScroll: true });
                  setSelected(row.original);
                }}
                className={cn(
                  "h-10 cursor-pointer",
                  row.original.level === "error" && "bg-destructive/[0.03]",
                  row.original.level === "warn" && "bg-amber-500/[0.03]",
                  (selected?.id === row.id || focusedId === row.id) &&
                    "bg-accent/70",
                )}
              >
                {row.getAllCells().map((cell) => {
                  const id = cell.column.id;
                  const content = flexRender(
                    cell.column.columnDef.cell,
                    cell.getContext(),
                  );
                  return (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        "px-3 py-1 first:pl-3.5 last:pr-4",
                        id === "durationMs" && "text-right",
                        id === "createdAt" && "border-l-2 border-l-transparent",
                        id === "createdAt" &&
                          row.original.level === "error" &&
                          "border-l-destructive",
                        id === "createdAt" &&
                          row.original.level === "warn" &&
                          "border-l-amber-500",
                      )}
                    >
                      {id === "event" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-log-entry=""
                          aria-haspopup="dialog"
                          tabIndex={
                            focusedId === row.id ||
                            (index === 0 &&
                              !entries.some((entry) => entry.id === focusedId))
                              ? 0
                              : -1
                          }
                          ref={(button) => {
                            if (button) rowButtons.current.set(row.id, button);
                            else rowButtons.current.delete(row.id);
                          }}
                          onFocus={() => setFocusedId(row.id)}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelected(row.original);
                          }}
                          className="flex h-7 w-full min-w-0 justify-start gap-2 rounded-sm px-0 text-left font-normal hover:bg-transparent dark:hover:bg-transparent"
                        >
                          {content}
                        </Button>
                      ) : (
                        content
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {logs.isPending && (
          <span className="sr-only" role="status">
            正在加载日志…
          </span>
        )}
        {logs.isSuccess && entries.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <Terminal
              className="size-5 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-sm font-medium">
              {filtered ? "暂无符合条件的日志" : "暂无系统日志"}
            </p>
            <Button
              variant="ghost"
              size="sm"
              disabled={!filtered}
              onClick={reset}
            >
              重置筛选
            </Button>
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums"
            role="status"
          >
            {logs.data && (
              <span>
                第 {entries.length ? offset + 1 : 0}–
                {entries.length ? offset + entries.length : 0} 条 / 共 {total}{" "}
                条
              </span>
            )}
            {entries.length > 0 && (
              <span>
                <span className={cn(errors > 0 && redText)}>错误 {errors}</span>{" "}
                ·{" "}
                <span className={cn(warnings > 0 && amberText)}>
                  警告 {warnings}
                </span>
              </span>
            )}
          </div>
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              <ChevronLeft aria-hidden="true" />
              上一页
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              下一页
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </footer>
      </section>
      <LogInspector entry={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
