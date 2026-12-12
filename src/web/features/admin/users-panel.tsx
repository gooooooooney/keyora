import { useQuery } from "@tanstack/react-query";
import {
  CircleCheck,
  CircleMinus,
  LogOut,
  Mail,
  MoreHorizontal,
  Search,
  UserCheck,
  UserX,
} from "lucide-react";
import { useId, useState } from "react";
import {
  getAdminUsers,
  revokeAdminUserSessions,
  setAdminUserActive,
} from "../../../adapters/http/admin/client";
import { resendInvitation } from "../../../adapters/http/auth/client";
import type { AdminUserSummary } from "../../../contracts/admin";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Input } from "../../ui/input";
import { LoadingState } from "../../ui/loading-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../ui/table";
import { UserStatusBadge } from "./badges";
import { Feedback, RefreshButton } from "./feedback";
import { formatBytes, formatDateTime } from "./format";
import { InvitationDialog, invitationEmailError } from "./invitation-dialog";

const columns = [
  "邮箱",
  "角色",
  "状态",
  "邮箱验证",
  "会话 / 最近登录",
  "密码库元数据",
  "操作",
];
const labelClass =
  "inline-flex rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-xs text-muted-foreground";

export function UsersPanel({ currentEmail }: { currentEmail: string }) {
  const scope = useId();
  const {
    data,
    error: loadError,
    isPending,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["admin", scope, "users"],
    queryFn: getAdminUsers,
    gcTime: 0,
    retry: false,
  });
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{
    message: string;
    error?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<AdminUserSummary | null>(
    null,
  );

  async function runAction(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      setFeedback({ message: await action() });
    } catch (error) {
      setFeedback({
        message:
          error instanceof Error ? error.message : "操作未完成，请重试。",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  function setActive(user: AdminUserSummary, active: boolean) {
    if (user.email === currentEmail || user.pendingDeletionAt !== null) return;
    void runAction(async () => {
      const result = await setAdminUserActive(user.id, active);
      await refetch();
      return active
        ? `已启用 ${result.email}，该用户可重新登录。`
        : `已禁用 ${result.email}，并踢出其 ${result.revokedSessions} 个会话。`;
    });
  }

  function revokeSessions(user: AdminUserSummary) {
    void runAction(async () => {
      const result = await revokeAdminUserSessions(user.id);
      await refetch();
      return `已踢出 ${result.email} 的 ${result.revokedSessions} 个会话。`;
    });
  }

  function resendInvite(user: AdminUserSummary) {
    if (user.pendingDeletionAt !== null) return;
    void runAction(async () => {
      const result = await resendInvitation(user.email);
      if (!result.emailSent)
        throw new Error(invitationEmailError(result.emailError));
      return `已向 ${result.email} 重新发送邀请邮件。`;
    });
  }

  const users = data?.users;
  const filtered =
    users?.filter((user) =>
      user.email.toLowerCase().includes(search.trim().toLowerCase()),
    ) ?? [];
  const confirmedUser = users?.find((user) => user.id === confirmTarget?.id);

  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-labelledby="admin-users-title"
    >
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="admin-users-title">受邀用户</h2>
            {users && <span className={labelClass}>共 {users.length} 人</span>}
          </div>
          <p className="text-xs text-muted-foreground">
            密码库端到端加密，此处仅显示条目数量与密文大小。
          </p>
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 sm:flex-none">
          <div className="relative min-w-0 flex-1 basis-40 sm:w-52">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="按邮箱搜索受邀用户"
              placeholder="搜索邮箱…"
              className="h-8 pl-8"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <RefreshButton
            busy={isFetching || busy}
            onClick={() => void refetch()}
          />
          <InvitationDialog users={users} onInvited={refetch} />
        </div>
      </header>

      {loadError && <Feedback error>{loadError.message}</Feedback>}
      {feedback && (
        <Feedback error={feedback.error}>{feedback.message}</Feedback>
      )}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {isPending && <LoadingState label="正在加载用户列表…" />}
        {users && (
          <Table
            aria-label="受邀用户列表"
            aria-busy={isFetching}
            className="min-w-[850px] border-collapse"
          >
            <TableHeader className="bg-muted/30">
              <TableRow className="hover:bg-transparent">
                {columns.map((label) => (
                  <TableHead
                    key={label}
                    scope="col"
                    className="px-3 text-xs text-muted-foreground first:pl-4 last:text-right"
                  >
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={columns.length}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    {search.trim() ? "未找到匹配的邮箱" : "暂无受邀用户"}
                  </TableCell>
                </TableRow>
              )}
              {filtered.map((user) => {
                const self = user.email === currentEmail;
                const pending = user.pendingDeletionAt !== null;
                const VerificationIcon = user.emailVerified
                  ? CircleCheck
                  : CircleMinus;
                const StatusIcon = user.active ? UserX : UserCheck;
                return (
                  <TableRow key={user.id} className="h-12">
                    <TableCell className="max-w-64 px-3 pl-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="max-w-full truncate font-mono text-xs font-medium"
                          title={user.email}
                        >
                          {user.email}
                        </span>
                        {self && <span className={labelClass}>当前账户</span>}
                      </div>
                    </TableCell>
                    <TableCell className="px-3">
                      <span className={labelClass}>
                        {user.role === "superadmin" ? "超级管理员" : "成员"}
                      </span>
                    </TableCell>
                    <TableCell className="px-3">
                      <UserStatusBadge
                        active={user.active}
                        pendingDeletionAt={user.pendingDeletionAt}
                      />
                      {pending && (
                        <div className="mt-1 font-mono text-xs text-muted-foreground tabular-nums">
                          {formatDateTime(user.pendingDeletionAt)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="px-3">
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <VerificationIcon
                          className="size-3.5"
                          aria-hidden="true"
                        />
                        {user.emailVerified ? "已验证" : "未验证"}
                      </span>
                    </TableCell>
                    <TableCell className="px-3 text-xs">
                      <div className="tabular-nums">
                        {user.activeSessions} 个活跃会话
                      </div>
                      <div className="mt-0.5 font-mono text-muted-foreground tabular-nums">
                        {formatDateTime(user.lastSessionAt)}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 font-mono text-xs text-muted-foreground tabular-nums">
                      {user.hasVault
                        ? `${user.vaultObjectCount} 条 · ${formatBytes(user.vaultCiphertextBytes)}`
                        : "未创建"}
                    </TableCell>
                    <TableCell className="px-3 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={busy}
                              aria-label={`${user.email} 的账户操作`}
                            />
                          }
                        >
                          <MoreHorizontal aria-hidden="true" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-40">
                          <DropdownMenuItem
                            disabled={pending}
                            onClick={() => resendInvite(user)}
                          >
                            <Mail aria-hidden="true" />
                            重发邀请邮件
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={user.activeSessions === 0}
                            onClick={() => revokeSessions(user)}
                          >
                            <LogOut aria-hidden="true" />
                            踢出全部会话
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            disabled={self || pending}
                            variant={user.active ? "destructive" : "default"}
                            onClick={() => {
                              if (user.active) setConfirmTarget(user);
                              else setActive(user, true);
                            }}
                          >
                            <StatusIcon aria-hidden="true" />
                            {user.active ? "禁用账户" : "启用账户"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认禁用用户</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              禁用 {confirmTarget?.email}{" "}
              后，该用户的所有会话将立即退出，且在重新启用前无法登录。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              取消
            </DialogClose>
            <Button
              variant="destructive"
              disabled={
                busy ||
                !confirmedUser?.active ||
                confirmedUser.pendingDeletionAt !== null ||
                confirmedUser.email === currentEmail
              }
              onClick={() => {
                if (confirmedUser) {
                  setConfirmTarget(null);
                  setActive(confirmedUser, false);
                }
              }}
            >
              确认禁用
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
