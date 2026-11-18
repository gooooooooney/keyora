import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { VaultController } from "../../session/use-vault-session";
import { downloadFile, PasswordField } from "../shared";

export function VaultBackupExport({ app }: { app: VaultController }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [masterPassword, setMasterPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const busy =
    app.busy || (app.view.kind === "open" && app.view.write === "unknown");

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function close() {
    setOpen(false);
    setMasterPassword("");
    setPassphrase("");
    setConfirmation("");
    setError("");
  }

  return (
    <>
      <button
        type="button"
        className="button secondary small"
        disabled={busy}
        onClick={() => setOpen(true)}
      >
        <Download size={14} aria-hidden="true" />
        导出加密备份
      </button>
      {open && (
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
            <h2 id="vault-backup-title">导出加密备份</h2>
          </div>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (passphrase !== confirmation) {
                setError("两次输入的备份口令不一致。");
                return;
              }
              setError("");
              const token = app.epoch;
              const reply = await app.perform({
                kind: "export-backup",
                masterPassword,
                passphrase,
              });
              if (!app.isCurrent(token) || !reply) return;
              if (reply.kind === "error") {
                setError(reply.message);
                return;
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
                <p>
                  备份包含已保存的账号、文件夹、收藏和回收站。
                  恢复时需要独立备份口令，忘记后无法打开文件。
                </p>
                <PasswordField
                  label="验证主密码"
                  value={masterPassword}
                  onChange={setMasterPassword}
                />
                <PasswordField
                  label="独立备份口令"
                  value={passphrase}
                  onChange={setPassphrase}
                  minLength={12}
                  autoComplete="new-password"
                />
                <p className="help-text">至少 12 个字符，且与主密码不同。</p>
                <PasswordField
                  label="确认备份口令"
                  value={confirmation}
                  onChange={setConfirmation}
                  minLength={12}
                  autoComplete="new-password"
                />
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
                  {busy ? "正在加密…" : "下载备份"}
                </button>
              </div>
            </fieldset>
          </form>
        </dialog>
      )}
    </>
  );
}
