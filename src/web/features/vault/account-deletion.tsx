import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { VaultController } from "../../session/use-vault-session";
import { Button } from "../../ui/button";

const confirmationText = "删除账户";

export function VaultAccountDeletion({
  app,
  hasVault,
  disabled = false,
}: {
  app: VaultController;
  hasVault: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const {
    register,
    handleSubmit,
    reset,
    resetField,
    formState: { errors },
  } = useForm({
    defaultValues: {
      accountPassword: "",
      masterPassword: "",
      confirmation: "",
    },
    resolver: zodResolver(
      z.strictObject({
        accountPassword: z.string().min(1).max(128),
        masterPassword: z
          .string()
          .min(hasVault ? 1 : 0)
          .max(4096),
        confirmation: z
          .string()
          .refine(
            (value) => value === confirmationText,
            "请输入「删除账户」以确认。",
          ),
      }),
    ),
  });
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  function close() {
    reset();
    setError("");
    setOpen(false);
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={app.busy || disabled}
        onClick={() => {
          if (app.hasUnsaved()) {
            app.setNotice("请先完成或放弃当前编辑，再删除账户。");
            return;
          }
          setOpen(true);
        }}
      >
        删除账户
      </Button>
      {open && (
        <dialog
          ref={dialog}
          className="confirm-dialog"
          aria-labelledby="account-delete-title"
          onCancel={(event) => {
            event.preventDefault();
            if (!app.busy) close();
          }}
        >
          <div className="dialog-heading">
            <h2 id="account-delete-title">永久删除账户</h2>
          </div>
          <form
            onSubmit={handleSubmit(
              async ({ masterPassword, accountPassword }) => {
                setError("");
                const token = app.epoch;
                const reply = await app.perform({
                  kind: "delete-account",
                  accountPassword,
                  masterPassword: hasVault ? masterPassword : null,
                });
                if (!app.isCurrent(token)) return;
                resetField("accountPassword");
                resetField("masterPassword");
                if (reply?.kind === "error") setError(reply.message);
              },
            )}
          >
            <fieldset disabled={app.busy}>
              <div className="dialog-content">
                <p>
                  <strong>
                    删除后，所有设备会退出登录，在线账户和密码库将被清理，无法从应用恢复。
                  </strong>
                </p>
                {hasVault && <p>如需保留记录，请先导出加密备份。</p>}
                <p>
                  已下载的文件不会被删除。服务端备份的最终清除期限尚未公布。
                </p>
                {hasVault && (
                  <label className="field">
                    验证主密码
                    <input
                      type="password"
                      autoComplete="off"
                      maxLength={4096}
                      required
                      {...register("masterPassword")}
                    />
                  </label>
                )}
                <label className="field">
                  当前账户登录密码
                  <input
                    type="password"
                    autoComplete="current-password"
                    maxLength={128}
                    required
                    {...register("accountPassword")}
                  />
                </label>
                <label className="field">
                  输入「删除账户」以确认
                  <input
                    type="text"
                    autoComplete="off"
                    required
                    {...register("confirmation")}
                  />
                </label>
                {(error || errors.confirmation) && (
                  <p className="form-error" role="alert">
                    {error || errors.confirmation?.message}
                  </p>
                )}
              </div>
              <div className="dialog-actions">
                <Button type="button" variant="outline" onClick={close}>
                  取消
                </Button>
                <Button type="submit" variant="destructive">
                  {app.busy ? "正在删除…" : "永久删除账户"}
                </Button>
              </div>
            </fieldset>
          </form>
        </dialog>
      )}
    </>
  );
}
