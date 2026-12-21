import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { VaultReply } from "../../../contracts/vault-worker";
import { MAX_BACKUP_BYTES } from "../../../core/backup/format";
import type { VaultController } from "../../session/use-vault-session";
import { PasswordField } from "../shared";

export function VaultBackupRestore({
  app,
  editing,
  disabled = false,
}: {
  app: VaultController;
  editing: boolean;
  disabled?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [master, setMaster] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [preview, setPreview] = useState<Pick<
    Extract<VaultReply, { kind: "backup-preview" }>,
    "generationId" | "records" | "folders" | "trash"
  > | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const busy =
    reading ||
    app.busy ||
    (app.view.kind === "open" && app.view.write === "unknown");
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  function close() {
    setOpen(false);
    setFile(null);
    setMaster("");
    setPassphrase("");
    setPreview(null);
    setSaved(false);
    setError("");
  }
  return (
    <>
      <button
        type="button"
        className="button secondary small"
        disabled={busy || editing || disabled}
        onClick={() => setOpen(true)}
      >
        <Upload size={14} aria-hidden="true" />
        从备份还原
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="confirm-dialog"
          aria-labelledby="vault-restore-title"
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) close();
          }}
        >
          <div className="dialog-heading">
            <h2 id="vault-restore-title">从备份还原</h2>
          </div>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              setError("");
              const token = app.epoch;
              if (preview) {
                if (!saved) return;
                const result = await app.perform(
                  {
                    kind: "restore-backup",
                    generationId: preview.generationId,
                  },
                  "备份还原完成。",
                );
                if (!app.isCurrent(token)) return;
                if (result?.kind === "result") {
                  app.signalUpdate();
                  close();
                } else {
                  setError(
                    result?.kind === "error"
                      ? result.message
                      : "请重新校验备份后重试。",
                  );
                  setPreview(null);
                  setSaved(false);
                }
                return;
              }
              if (!file || file.size === 0 || file.size > MAX_BACKUP_BYTES) {
                setError("请选择不超过 24 MiB 的 Keyora 加密备份。");
                return;
              }
              setReading(true);
              try {
                const content = await file.text();
                if (!app.isCurrent(token)) return;
                const result = await app.perform({
                  kind: "preview-backup",
                  file: content,
                  masterPassword: master,
                  passphrase,
                });
                if (!app.isCurrent(token)) return;
                if (result?.kind === "backup-preview") {
                  const { generationId, records, folders, trash } = result;
                  setPreview({ generationId, records, folders, trash });
                  setMaster("");
                  setPassphrase("");
                } else
                  setError(
                    result?.kind === "error"
                      ? result.message
                      : "无法校验备份，请重试。",
                  );
              } catch {
                if (app.isCurrent(token))
                  setError("无法读取备份文件，请重新选择。");
              } finally {
                if (app.isCurrent(token)) setReading(false);
              }
            }}
          >
            <fieldset disabled={busy}>
              <div className="dialog-content">
                {preview ? (
                  <>
                    <p>
                      备份校验通过。账号 {preview.records} 个，文件夹{" "}
                      {preview.folders} 个，回收站 {preview.trash} 个。
                    </p>
                    <p>确认后将整体替换当前密码库。</p>
                    <label className="check-field">
                      <input
                        type="checkbox"
                        checked={saved}
                        onChange={(event) => setSaved(event.target.checked)}
                      />
                      我已保存当前密码库的加密备份
                    </label>
                  </>
                ) : (
                  <>
                    <p>
                      请先导出并保存当前密码库的加密备份，再选择要还原的文件。
                    </p>
                    <label className="field">
                      备份文件
                      <input
                        type="file"
                        accept=".json,application/json"
                        required
                        onChange={(event) =>
                          setFile(event.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                    <PasswordField
                      label="验证主密码"
                      value={master}
                      onChange={setMaster}
                    />
                    <PasswordField
                      label="备份口令"
                      value={passphrase}
                      onChange={setPassphrase}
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
                <button
                  type="submit"
                  className={preview ? "button danger" : "button primary"}
                  disabled={preview !== null && !saved}
                >
                  {busy ? "处理中…" : preview ? "确认替换" : "校验备份"}
                </button>
              </div>
            </fieldset>
          </form>
        </dialog>
      )}
    </>
  );
}
