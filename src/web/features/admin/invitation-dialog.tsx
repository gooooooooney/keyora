import { UserPlus } from "lucide-react";
import { useId, useState } from "react";
import {
  inviteAccount,
  resendInvitation,
} from "../../../adapters/http/auth/client";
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
  DialogTrigger,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Feedback } from "./feedback";

export function invitationEmailError(error: string | undefined) {
  return `邀请邮件发送失败${error ? `（${error}）` : ""}，请稍后重试。`;
}

type Result =
  | { kind: "success"; message: string }
  | { kind: "error"; message: string; retryEmail?: string };

export function InvitationDialog({
  users,
  onInvited,
}: {
  users: AdminUserSummary[] | undefined;
  onInvited: () => Promise<unknown>;
}) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const retryEmail = result?.kind === "error" ? result.retryEmail : undefined;
  const pendingDeletion = users?.some(
    (user) => user.email === retryEmail && user.pendingDeletionAt !== null,
  );

  async function send(target: string, resend: boolean) {
    if (busy || (resend && pendingDeletion)) return;
    setBusy(true);
    try {
      const response = await (resend
        ? resendInvitation(target)
        : inviteAccount(target));
      if (!resend) {
        setEmail("");
        await onInvited();
      }
      if (response.emailSent) {
        setResult({
          kind: "success",
          message: resend
            ? `已向 ${response.email} 重新发送邀请邮件。`
            : `已创建 ${response.email} 并发送邀请邮件。`,
        });
      } else {
        const message = invitationEmailError(response.emailError);
        setResult({
          kind: "error",
          message: resend ? message : `已创建 ${response.email}。 ${message}`,
          retryEmail: response.email,
        });
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "邀请操作未完成，请重试。";
      // The auth client represents HTTP 409 using its existing conflict message.
      setResult({
        kind: "error",
        message,
        retryEmail: resend || message.includes("已有账户") ? target : undefined,
      });
      if (!resend && message.includes("已有账户")) await onInvited();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (next) {
          setEmail("");
          setResult(null);
        }
      }}
    >
      <DialogTrigger render={<Button type="button" size="sm" />}>
        <UserPlus aria-hidden="true" />
        邀请用户
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>邀请用户</DialogTitle>
          <DialogDescription>受邀人可使用邮箱验证码登录。</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send(email.trim().toLowerCase(), false);
          }}
        >
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor={inputId}>
              受邀用户邮箱
            </label>
            <Input
              id={inputId}
              type="email"
              autoComplete="off"
              required
              maxLength={254}
              placeholder="user@example.com"
              value={email}
              disabled={busy}
              onChange={(event) => {
                setEmail(event.target.value);
                setResult(null);
              }}
            />
          </div>
          {result && (
            <Feedback error={result.kind === "error"}>
              {result.message}
            </Feedback>
          )}
          {retryEmail &&
            (pendingDeletion ? (
              <p className="text-xs text-muted-foreground">
                该账户待注销，无法重发邀请。
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                disabled={busy}
                onClick={() => void send(retryEmail, true)}
              >
                重新发送邀请邮件
              </Button>
            ))}
          <DialogFooter>
            <DialogClose
              render={
                <Button type="button" variant="outline" disabled={busy} />
              }
            >
              关闭
            </DialogClose>
            <Button type="submit" disabled={busy || !email.trim()}>
              {busy ? "正在发送…" : "发送邀请邮件"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
