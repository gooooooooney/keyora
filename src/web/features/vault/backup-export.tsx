import { ChevronDown, Download, FileSpreadsheet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { VaultController } from "../../session/use-vault-session";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { downloadFile, PasswordField } from "../shared";

export function VaultBackupExport({
  app,
  disabled = false,
}: {
  app: VaultController;
  disabled?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"backup" | "csv" | null>(null);
  const [masterPassword, setMasterPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const busy =
    app.busy || (app.view.kind === "open" && app.view.write === "unknown");

  useEffect(() => {
    if (mode) dialog.current?.showModal();
  }, [mode]);

  function close() {
    setMode(null);
    setMasterPassword("");
    setPassphrase("");
    setConfirmation("");
    setError("");
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button type="button" variant="outline" size="sm" />}
          disabled={busy || disabled}
        >
          <Download data-icon="inline-start" aria-hidden="true" />
          导出
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setMode("backup")}>
              <Download aria-hidden="true" />
              导出加密备份
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setMode("csv")}>
              <FileSpreadsheet aria-hidden="true" />
              导出明文 CSV
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {mode && (
        <dialog
          ref={dialog}
          className="confirm-dialog"
          aria-labelledby="vault-backup-title"
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) close();
          }}
        >
          <div className="dialog-heading">
            <h2 id="vault-backup-title">
              {mode === "csv" ? "导出明文 CSV" : "导出加密备份"}
            </h2>
          </div>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (mode === "backup" && passphrase !== confirmation) {
                setError("两次输入的备份口令不一致。");
                return;
              }
              setError("");
              const token = app.epoch;
              const reply = await app.perform(
                mode === "csv"
                  ? { kind: "export-csv", masterPassword }
                  : { kind: "export-backup", masterPassword, passphrase },
              );
              if (!app.isCurrent(token) || !reply) return;
              if (reply.kind === "error") {
                setError(reply.message);
                return;
              }
              if (reply.kind === "csv-export") {
                downloadFile("keyora.csv", reply.csv, "text/csv;charset=utf-8");
                app.setNotice("明文 CSV 已下载，请妥善保管。");
                close();
              }
              if (reply.kind === "backup") {
                downloadFile("keyora-backup.json", reply.encryptedFile);
                app.setNotice("加密备份已下载。请另行保管备份口令。");
                close();
              }
            }}
          >
            <fieldset disabled={busy}>
              <div className="dialog-content">
                {mode === "csv" ? (
                  <p>
                    <strong>CSV 不加密，包含明文密码。</strong>{" "}
                    导出包含所有未删除的已保存账号。请勿分享文件，用完后请删除。
                  </p>
                ) : (
                  <p>
                    备份包含已保存的账号、文件夹、收藏和回收站。恢复时需要独立备份口令，忘记后无法打开文件。
                  </p>
                )}
                <PasswordField
                  label="验证主密码"
                  maxLength={4096}
                  value={masterPassword}
                  onChange={setMasterPassword}
                />
                {mode === "backup" && (
                  <>
                    <PasswordField
                      label="独立备份口令"
                      value={passphrase}
                      onChange={setPassphrase}
                      minLength={12}
                      autoComplete="new-password"
                    />
                    <p className="help-text">
                      至少 12 个字符，且与主密码不同。
                    </p>
                    <PasswordField
                      label="确认备份口令"
                      value={confirmation}
                      onChange={setConfirmation}
                      minLength={12}
                      autoComplete="new-password"
                    />
                  </>
                )}
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
              </div>
              <div className="dialog-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={close}
                >
                  取消
                </button>
                <button type="submit" className="button primary">
                  {busy
                    ? "正在处理…"
                    : mode === "csv"
                      ? "确认导出明文 CSV"
                      : "下载备份"}
                </button>
              </div>
            </fieldset>
          </form>
        </dialog>
      )}
    </>
  );
}
