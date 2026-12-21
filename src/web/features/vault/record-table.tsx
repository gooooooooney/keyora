import {
  type ColumnDef,
  createPaginatedRowModel,
  createSortedRowModel,
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  MoreHorizontal,
  Pencil,
  Star,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
  type VaultData,
  type VaultRecord,
  websiteHref,
} from "../../../core/domain/vault";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../ui/table";

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
});

export function VaultRecordTable({
  records,
  folders,
  busy,
  writesBlocked = false,
  selectedId,
  renderName,
  onView,
  onEdit,
  onTrash,
  onPurge,
  onCopy,
}: {
  records: VaultRecord[];
  folders: VaultData["folders"];
  busy: boolean;
  /** 离线时禁用依赖联网写入的行操作，查看与复制保持可用。 */
  writesBlocked?: boolean;
  selectedId?: string;
  renderName?: (record: VaultRecord, name: ReactNode) => ReactNode;
  onView: (record: VaultRecord) => void;
  onEdit: (record: VaultRecord) => void;
  onTrash: (record: VaultRecord) => void;
  onPurge: (record: VaultRecord) => void;
  onCopy: (record: VaultRecord, field: "username" | "password") => void;
}) {
  const [reveal, setReveal] = useState<Pick<
    VaultRecord,
    "id" | "revision"
  > | null>(null);
  useEffect(() => {
    if (selectedId) setReveal(null);
  }, [selectedId]);
  useEffect(() => {
    const hide = () => setReveal(null);
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const columns: ColumnDef<typeof features, VaultRecord>[] = [
    {
      accessorKey: "name",
      sortFn: (a, b) => a.original.name.localeCompare(b.original.name, "zh-CN"),
      header: ({ column }) => {
        const order = column.getIsSorted();
        const SortIcon =
          order === "asc"
            ? ArrowUp
            : order === "desc"
              ? ArrowDown
              : ArrowDownUp;
        return (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2"
            onClick={() => column.toggleSorting(order === "asc")}
          >
            账号 <SortIcon aria-hidden="true" />
          </Button>
        );
      },
      cell: ({ row }) => {
        const record = row.original;
        const name = (
          <>
            <span className="min-w-0">
              <strong className="block truncate font-medium">
                {record.name}
              </strong>
              {(record.website || record.username) && (
                <span className="block truncate text-xs text-muted-foreground">
                  {record.website || record.username}
                </span>
              )}
            </span>
            {record.favorite && (
              <Star
                className="size-3 shrink-0 text-muted-foreground"
                fill="currentColor"
                aria-label="已收藏"
              />
            )}
          </>
        );
        return renderName ? (
          renderName(record, name)
        ) : (
          <button
            type="button"
            className="vault-table-name"
            disabled={busy}
            onClick={() => onView(record)}
          >
            {name}
          </button>
        );
      },
    },
    {
      accessorKey: "username",
      header: "用户名",
      cell: ({ row }) => (
        <span className="block truncate">
          {row.original.username || "未填写"}
        </span>
      ),
    },
    {
      id: "password",
      header: "密码",
      cell: ({ row }) => {
        const record = row.original;
        const visible =
          reveal?.id === record.id && reveal.revision === record.revision;
        return (
          <div className="flex items-center gap-0.5">
            <span
              className={`min-w-0 flex-1 truncate font-mono ${visible ? "" : "text-muted-foreground"}`}
            >
              {visible ? record.password : "••••••••"}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-sm:size-6"
              aria-label={`${visible ? "隐藏" : "显示"} ${record.name} 的密码`}
              aria-pressed={visible}
              onClick={() =>
                setReveal(
                  visible ? null : { id: record.id, revision: record.revision },
                )
              }
            >
              {visible ? (
                <EyeOff aria-hidden="true" />
              ) : (
                <Eye aria-hidden="true" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-sm:size-6"
              aria-label={`复制 ${record.name} 的密码`}
              title="复制密码"
              disabled={busy}
              onClick={() => onCopy(record, "password")}
            >
              <Copy aria-hidden="true" />
            </Button>
          </div>
        );
      },
    },
    {
      id: "folder",
      header: "文件夹",
      cell: ({ row }) => (
        <span className="block truncate text-muted-foreground">
          {folders.find(({ id }) => id === row.original.folderId)?.name ??
            "未分类"}
        </span>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">操作</span>,
      cell: ({ row }) => {
        const record = row.original;
        const href = websiteHref(record.website);
        return (
          <div className="flex items-center justify-end gap-0.5">
            {record.deletedAt === null && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={busy || writesBlocked}
                aria-label={`编辑 ${record.name}`}
                onClick={() => onEdit(record)}
              >
                <Pencil aria-hidden="true" />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon-sm" />}
                aria-label={`${record.name} 的更多操作`}
                disabled={busy}
              >
                <MoreHorizontal aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={() => onView(record)}>
                    <Eye aria-hidden="true" />
                    查看详情
                  </DropdownMenuItem>
                  {href && (
                    <DropdownMenuItem
                      render={
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer noopener"
                        />
                      }
                    >
                      <ExternalLink aria-hidden="true" />
                      打开网站
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => onCopy(record, "password")}>
                    <Copy aria-hidden="true" />
                    复制密码
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!record.username}
                    onClick={() => onCopy(record, "username")}
                  >
                    <Copy aria-hidden="true" />
                    复制用户名
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={writesBlocked}
                    onClick={() =>
                      record.deletedAt === null
                        ? onTrash(record)
                        : onPurge(record)
                    }
                  >
                    <Trash2 aria-hidden="true" />
                    {record.deletedAt === null ? "移至回收站" : "永久删除"}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
    },
  ];
  const table = useTable({
    features,
    data: records,
    columns,
    getRowId: (record) => record.id,
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
    autoResetPageIndex: false,
  });
  const { pageIndex } = table.state.pagination;
  const pageCount = table.getPageCount();
  const { setPageIndex } = table;
  useEffect(() => {
    if (pageIndex >= pageCount) setPageIndex(Math.max(0, pageCount - 1));
  }, [pageCount, pageIndex, setPageIndex]);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="overflow-hidden rounded-md border border-solid border-border bg-background">
        <Table className="vault-table" aria-label="账号表格">
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={`vault-column-${header.column.id}`}
                    scope="col"
                    aria-sort={
                      header.column.id === "name"
                        ? header.column.getIsSorted() === "asc"
                          ? "ascending"
                          : header.column.getIsSorted() === "desc"
                            ? "descending"
                            : "none"
                        : undefined
                    }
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
            {table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.id === selectedId ? "selected" : undefined}
              >
                {row.getAllCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={`vault-column-${cell.column.id}`}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{records.length} 条记录</span>
        {pageCount > 1 && (
          <div className="flex items-center gap-1 tabular-nums">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="上一页"
              onClick={() => {
                setReveal(null);
                table.previousPage();
              }}
              disabled={!table.getCanPreviousPage()}
            >
              <ArrowLeft />
            </Button>
            <span>
              {pageIndex + 1} / {pageCount}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="下一页"
              onClick={() => {
                setReveal(null);
                table.nextPage();
              }}
              disabled={!table.getCanNextPage()}
            >
              <ArrowRight />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
