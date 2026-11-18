import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { VaultController } from "../../session/use-vault-session";
import { Button } from "../../ui/button";

const prepareSchema = z
  .strictObject({
    currentSecret: z.string().min(1).max(4096),
    newMaster: z.string().min(12).max(4096),
    confirmation: z.string(),
  })
  .refine((fields) => fields.newMaster === fields.confirmation, {
    path: ["confirmation"],
    error: "两次输入的新主密码不一致。",
  });
const confirmSchema = z.strictObject({
  accountPassword: z.string().min(1).max(128),
  recoverySuffix: z.string().length(8),
  saved: z.boolean().refine(Boolean),
});

export function VaultKeyChange({
  app,
  method,
  disabled = false,
}: {
  app: VaultController;
  method: "recovery" | "master";
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState("");
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const prepare = useForm({
    defaultValues: { currentSecret: "", newMaster: "", confirmation: "" },
    resolver: zodResolver(prepareSchema),
  });
  const confirm = useForm({
    defaultValues: { accountPassword: "", recoverySuffix: "", saved: false },
    resolver: zodResolver(confirmSchema),
  });
  const title = method === "recovery" ? "重设主密码" : "更新主密码与恢复密钥";
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  function close() {
    setOpen(false);
    setRecoveryKey("");
    setError("");
    setUncertain(false);
    prepare.reset();
    confirm.reset();
  }
  function cancel() {
    if (recoveryKey) void app.perform({ kind: "cancel-key-change" });
    close();
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || app.busy}
        onClick={() => setOpen(true)}
      >
        <KeyRound data-icon="inline-start" aria-hidden />
        {method === "recovery" ? "忘记主密码？" : "密钥设置"}
      </Button>
      {open && (
        <dialog
          ref={dialog}
          className="confirm-dialog"
          aria-labelledby="vault-key-change-title"
          onCancel={(event) => {
            event.preventDefault();
            if (!app.busy && !uncertain) cancel();
          }}
        >
          <div className="dialog-heading">
            <h2 id="vault-key-change-title">{title}</h2>
          </div>
          {recoveryKey ? (
            <form
              onSubmit={confirm.handleSubmit(
                async ({ accountPassword, recoverySuffix }) => {
                  setError("");
                  const token = app.epoch;
                  const result = await app.perform(
                    {
                      kind: "confirm-key-change",
                      accountPassword,
                      recoverySuffix,
                    },
                    "主密码和恢复密钥已更新，请用新主密码解锁。",
                  );
                  if (!app.isCurrent(token)) return;
                  confirm.resetField("accountPassword");
                  if (result?.kind === "result") close();
                  else if (result?.kind === "error") {
                    setError(result.message);
                    if (result.code === "unknown") setUncertain(true);
                    if (result.code === "conflict") {
                      setUncertain(false);
                      setRecoveryKey("");
                      confirm.reset();
                    }
                  }
                },
              )}
            >
              <fieldset disabled={app.busy}>
                <div className="dialog-content">
                  <p>
                    请先保存新恢复密钥。更新完成后，原恢复密钥不能用于当前密码库。
                  </p>
                  <label className="field">
                    新恢复密钥
                    <input
                      aria-label="新恢复密钥"
                      readOnly
                      value={recoveryKey}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </label>
                  <label className="vault-check">
                    <input
                      type="checkbox"
                      required
                      {...confirm.register("saved")}
                    />
                    我已保存新恢复密钥
                  </label>
                  <label className="field">
                    新恢复密钥末尾 8 个字符
                    <input
                      required
                      minLength={8}
                      maxLength={8}
                      autoComplete="off"
                      {...confirm.register("recoverySuffix")}
                    />
                  </label>
                  <label className="field">
                    当前账户登录密码
                    <input
                      type="password"
                      required
                      maxLength={128}
                      autoComplete="current-password"
                      {...confirm.register("accountPassword")}
                    />
                  </label>
                  {error && (
                    <p className="form-error" role="alert">
                      {error}
                    </p>
                  )}
                </div>
                <div className="dialog-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uncertain}
                    onClick={cancel}
                  >
                    取消
                  </Button>
                  <Button type="submit">
                    {app.busy ? "正在更新…" : "确认更新密钥"}
                  </Button>
                </div>
              </fieldset>
            </form>
          ) : (
            <form
              onSubmit={prepare.handleSubmit(
                async ({ currentSecret, newMaster }) => {
                  setError("");
                  const token = app.epoch;
                  const result = await app.perform({
                    kind: "prepare-key-change",
                    method,
                    currentSecret,
                    newMaster,
                  });
                  if (!app.isCurrent(token)) return;
                  prepare.resetField("currentSecret");
                  if (result?.kind === "key-change-prepared") {
                    prepare.reset();
                    setRecoveryKey(result.recoveryKey);
                  } else if (result?.kind === "error") setError(result.message);
                },
              )}
            >
              <fieldset disabled={app.busy}>
                <div className="dialog-content">
                  <p>
                    {method === "recovery"
                      ? "使用原恢复密钥验证密码库，然后设置新的主密码。"
                      : "验证当前主密码后，设置主密码并生成新恢复密钥。"}
                  </p>
                  <label className="field">
                    {method === "recovery" ? "原恢复密钥" : "当前主密码"}
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      maxLength={4096}
                      {...prepare.register("currentSecret")}
                    />
                  </label>
                  <label className="field">
                    新主密码
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={4096}
                      {...prepare.register("newMaster")}
                    />
                  </label>
                  <label className="field">
                    确认新主密码
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={4096}
                      aria-invalid={Boolean(
                        prepare.formState.errors.confirmation,
                      )}
                      {...prepare.register("confirmation")}
                    />
                  </label>
                  {(error || prepare.formState.errors.confirmation) && (
                    <p className="form-error" role="alert">
                      {error || prepare.formState.errors.confirmation?.message}
                    </p>
                  )}
                </div>
                <div className="dialog-actions">
                  <Button type="button" variant="outline" onClick={cancel}>
                    取消
                  </Button>
                  <Button type="submit">
                    {app.busy ? "正在校验…" : "生成新恢复密钥"}
                  </Button>
                </div>
              </fieldset>
            </form>
          )}
        </dialog>
      )}
    </>
  );
}
