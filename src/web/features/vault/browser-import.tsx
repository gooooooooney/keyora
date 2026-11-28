import { FileSpreadsheet, Upload, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useDropzone } from "react-dropzone";
import {
  MAX_BROWSER_CSV_BYTES,
  previewBrowserCsv,
} from "../../../core/domain/browser-csv";
import type { VaultController } from "../../session/use-vault-session";
import { Button } from "../../ui/button";
import { Card, CardContent } from "../../ui/card";
import { cn } from "../../ui/cn";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../ui/dialog";
import { Field, FieldGroup } from "../../ui/field";

export function VaultBrowserImport({
  app,
  disabled,
}: {
  app: VaultController;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ReturnType<
    typeof previewBrowserCsv
  > | null>(null);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [dragging, setDragging] = useState(false);
  const busy = reading || app.busy;
  const importBlocked =
    !!preview &&
    (!preview.credentials.length ||
      (preview.issues.length > 0 && !skipInvalid));
  const readyToDrop = dragging && !busy && !disabled;
  const selectFile = useCallback((files: File[]) => {
    setPreview(null);
    setSkipInvalid(false);
    const candidate = files[0];
    if (
      files.length !== 1 ||
      !candidate ||
      !/\.csv$/i.test(candidate.name) ||
      !candidate.size ||
      candidate.size > MAX_BROWSER_CSV_BYTES
    ) {
      setFile(null);
      setError("请选择一个非空的 CSV 文件，大小不超过 8 MiB。");
      return;
    }
    setFile(candidate);
    setError("");
  }, []);
  const dropzone = useDropzone({
    disabled: busy || disabled,
    noDrag: true,
    preventDropOnDocument: false,
    accept: { "text/csv": [".csv"] },
    onDrop: (accepted, rejected) => selectFile(rejected.length ? [] : accepted),
  });

  useEffect(() => {
    if (!open) return;

    function onFileDrag(event: DragEvent) {
      const transfer = event.dataTransfer;
      if (!transfer?.types.includes("Files")) return;
      event.preventDefault();
      transfer.dropEffect = busy || disabled ? "none" : "copy";
      setDragging(!busy && !disabled);
    }

    function onDragLeave(event: DragEvent) {
      if (event.relatedTarget === null) clearDrag();
    }

    function clearDrag() {
      setDragging(false);
    }

    function onDrop(event: DragEvent) {
      const transfer = event.dataTransfer;
      if (!transfer?.types.includes("Files")) return;
      event.preventDefault();
      clearDrag();
      if (!busy && !disabled) selectFile(Array.from(transfer.files));
    }

    window.addEventListener("dragenter", onFileDrag, true);
    window.addEventListener("dragover", onFileDrag, true);
    window.addEventListener("dragleave", onDragLeave, true);
    window.addEventListener("drop", onDrop, true);
    window.addEventListener("dragend", clearDrag, true);
    return () => {
      window.removeEventListener("dragenter", onFileDrag, true);
      window.removeEventListener("dragover", onFileDrag, true);
      window.removeEventListener("dragleave", onDragLeave, true);
      window.removeEventListener("drop", onDrop, true);
      window.removeEventListener("dragend", clearDrag, true);
    };
  }, [open, busy, disabled, selectFile]);

  function close() {
    setOpen(false);
    setPreview(null);
    setSkipInvalid(false);
    setDragging(false);
    setFile(null);
    setError("");
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) setOpen(true);
        else if (busy) details.cancel();
        else close();
      }}
    >
      <DialogTrigger
        render={<Button variant="outline" size="sm" />}
        disabled={disabled || busy}
      >
        <Upload aria-hidden="true" />
        导入浏览器密码
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-md sm:p-6"
        overlayContent={
          <div
            aria-hidden="true"
            data-slot="csv-drop-overlay"
            className={cn(
              "pointer-events-none fixed inset-0 z-60 grid place-items-center bg-black/65 transition-opacity duration-200 ease-out motion-reduce:transition-none",
              readyToDrop ? "opacity-100" : "opacity-0",
            )}
          >
            <div
              data-slot="csv-drop-border"
              className="absolute inset-2 rounded-xl border-2 border-dashed border-white/75 sm:inset-3"
            />
            <div className="flex items-center gap-2 rounded-lg bg-background px-4 py-2.5 text-sm font-medium text-foreground shadow-lg">
              <Upload className="size-4" />
              松开以选择 CSV 文件
            </div>
          </div>
        }
        showCloseButton={!busy}
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="text-lg font-semibold tracking-tight">
            导入浏览器密码
          </DialogTitle>
          <DialogDescription>
            从 Chrome、Edge、Firefox 或 Safari 导入密码。重复账号会自动跳过。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-5"
          onSubmit={async (event) => {
            event.preventDefault();
            const view = app.view;
            if (
              busy ||
              disabled ||
              !file ||
              importBlocked ||
              view.kind !== "open"
            )
              return;
            setError("");
            const token = app.epoch;
            setReading(true);
            try {
              if (!preview) {
                let csv: string;
                try {
                  csv = new TextDecoder("utf-8", { fatal: true }).decode(
                    await file.arrayBuffer(),
                  );
                } catch {
                  setError("无法读取文件，请选择 UTF-8 编码的密码 CSV。");
                  return;
                }
                if (app.isCurrent(token)) setPreview(previewBrowserCsv(csv));
                return;
              }
              const result = await app.perform(
                {
                  kind: "apply",
                  intent: {
                    kind: "import-browser-csv",
                    credentials: preview.credentials,
                    baseGenerationId: view.generationId,
                    baseKeyRevision: view.keyRevision,
                  },
                },
                "密码导入完成，重复账号已跳过。",
              );
              if (!app.isCurrent(token)) return;
              if (result?.kind === "result") {
                app.signalUpdate();
                close();
              } else if (
                result?.kind === "error" &&
                result.code === "unknown"
              ) {
                close();
              } else {
                setError(
                  result?.kind === "error" ? result.message : "请稍后重试。",
                );
              }
            } catch (error) {
              setError(
                error instanceof Error ? error.message : "无法导入 CSV。",
              );
            } finally {
              setReading(false);
            }
          }}
        >
          <FieldGroup>
            <Field data-invalid={!!error}>
              <Card
                size="sm"
                className={cn(
                  "shadow-none",
                  !file && "border-dashed bg-muted/30",
                )}
              >
                <input
                  {...dropzone.getInputProps({ "aria-label": "密码 CSV 文件" })}
                />
                <CardContent>
                  {file ? (
                    <div className="flex min-w-0 items-center gap-3">
                      <FileSpreadsheet
                        className="size-5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate font-medium"
                          title={file.name}
                          role="status"
                        >
                          {file.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          已选择 CSV 文件
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy || disabled}
                        onClick={dropzone.open}
                      >
                        更换
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy}
                        aria-label="移除已选文件"
                        onClick={() => {
                          setFile(null);
                          setPreview(null);
                          setSkipInvalid(false);
                          setError("");
                        }}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ) : (
                    <div className="grid justify-items-center gap-3 py-2 text-center">
                      <Upload
                        className="size-5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <div className="space-y-1">
                        <p className="font-medium">
                          将密码 CSV 拖到网页任意位置
                        </p>
                        <p className="text-xs text-muted-foreground">
                          单个 CSV，最大 8 MiB
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || disabled}
                        onClick={dropzone.open}
                      >
                        选择文件
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
              {preview && (
                <div className="grid gap-3 rounded-lg border border-border p-3">
                  <p className="text-sm font-medium" aria-live="polite">
                    {preview.credentials.length} 条通过校验
                    {preview.issues.length > 0 &&
                      `，${preview.issues.length} 条有问题`}
                  </p>
                  {preview.issues.length > 0 && (
                    <>
                      <p className="text-xs text-muted-foreground">
                        编号从表头开始计数。
                      </p>
                      <ul className="grid max-h-36 gap-2 overflow-y-auto rounded-md bg-muted/40 p-3 text-sm">
                        {preview.issues.map(({ record, reasons }) => (
                          <li key={record}>
                            <span className="font-medium">第 {record} 条</span>
                            <span className="text-muted-foreground">
                              {" "}
                              · {reasons.join("、")}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {preview.credentials.length > 0 ? (
                        <label className="flex items-start gap-2 text-sm text-foreground">
                          <input
                            className="mt-0.5 size-4 accent-primary"
                            type="checkbox"
                            checked={skipInvalid}
                            disabled={busy || disabled}
                            onChange={(event) =>
                              setSkipInvalid(event.target.checked)
                            }
                          />
                          跳过有问题的记录，只导入通过校验的记录
                        </label>
                      ) : (
                        <p className="text-sm text-destructive">
                          请修正 CSV 后重新选择文件。
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </Field>
          </FieldGroup>
          <DialogFooter className="-mx-5 -mb-5 px-5 sm:-mx-6 sm:-mb-6 sm:px-6">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={busy || disabled || !file || importBlocked}
            >
              {preview
                ? busy
                  ? "正在导入…"
                  : "导入并同步"
                : busy
                  ? "正在预览…"
                  : "预览"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
