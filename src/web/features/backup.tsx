import { Download, FileCheck, Upload } from "lucide-react";
import { useState } from "react";
import { exportDemoBackup, parseDemoBackup } from "../../adapters/demo/backup";
import type { VaultData } from "../../core/domain/vault";
import type { DemoController } from "../session/use-demo-session";
import { ConfirmDialog, downloadFile, PasswordField } from "./shared";

type RestorePreview = { data: VaultData; revision: number };
export function Backup({ app }: { app: DemoController }) {
  const [master, setMaster] = useState("");
  const [exportPass, setExportPass] = useState("");
  const [importPass, setImportPass] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [safetyBackup, setSafetyBackup] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (app.phase.kind !== "unlocked") return null;
  const data = app.phase.data;
  return (
    <section className="backup-page">
      <div className="page-heading">
        <h1>备份与恢复</h1>
        <p>验证导出、校验与整体替换流程。</p>
      </div>
      <div className="inline-note">
        <strong>这是模拟备份，文件未加密。</strong>
        <p>仅允许演示数据。口令和校验用于模拟流程，不代表真实安全能力。</p>
      </div>
      <section className="settings-section vertical">
        <div>
          <h2>导出演示备份</h2>
          <p>包含全部账号、文件夹、收藏和回收站状态。</p>
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            void app.run(
              async (current) => {
                await app.service.authorize(master, current);
                const content = await exportDemoBackup(data, exportPass);
                return { content, revision: app.service.revision };
              },
              (result) => {
                downloadFile("keyora-demo-backup.json", result.content);
                setSafetyBackup(result.revision);
                setSaved(false);
                app.setNotice("演示备份已下载。文件未加密，请只保存虚构数据。");
              },
            );
          }}
        >
          <PasswordField
            label="验证主密码"
            value={master}
            onChange={setMaster}
          />
          <PasswordField
            label="独立备份口令"
            value={exportPass}
            onChange={setExportPass}
            minLength={8}
          />
          <button
            type="submit"
            className="button secondary"
            disabled={app.busy}
          >
            <Download size={14} />
            下载当前演示备份
          </button>
        </form>
      </section>
      <section className="settings-section vertical">
        <div>
          <h2>从备份恢复</h2>
          <p>先备份当前数据，再上传文件。校验通过后仍需确认，才会整体替换。</p>
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!file) {
              app.setNotice("请选择演示备份文件。");
              return;
            }
            if (file.size > 2 * 1024 * 1024) {
              app.setNotice("演示备份不能超过 2 MB。");
              return;
            }
            void app.run(async (current) => {
              await app.service.authorize(master, current);
              if (app.scenario === "corrupt-backup")
                throw new Error("模拟备份已损坏。当前密码库未改变。");
              const imported = await parseDemoBackup(
                await file.text(),
                importPass,
              );
              return { data: imported, revision: app.service.revision };
            }, setPreview);
          }}
        >
          <label className="field">
            演示备份文件
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setPreview(null);
              }}
              required
            />
          </label>
          <PasswordField
            label="备份口令"
            value={importPass}
            onChange={(value) => {
              setImportPass(value);
              setPreview(null);
            }}
          />
          <p className="help-text">
            验证主密码沿用上方输入。忘记主密码的恢复，请从解锁页进入。
          </p>
          <button
            type="submit"
            className="button secondary"
            disabled={app.busy}
          >
            <Upload size={14} />
            校验备份
          </button>
        </form>
        {preview ? (
          <section className="restore-preview" aria-label="备份摘要">
            <div className="preview-title">
              <FileCheck size={18} />
              <h3>备份校验通过</h3>
            </div>
            <dl className="summary-list">
              <div>
                <dt>账号</dt>
                <dd>
                  {
                    preview.data.records.filter(
                      (record) => record.deletedAt === null,
                    ).length
                  }
                </dd>
              </div>
              <div>
                <dt>文件夹</dt>
                <dd>{preview.data.folders.length}</dd>
              </div>
              <div>
                <dt>回收站</dt>
                <dd>
                  {
                    preview.data.records.filter(
                      (record) => record.deletedAt !== null,
                    ).length
                  }
                </dd>
              </div>
            </dl>
            <label className="check-field">
              <input
                type="checkbox"
                checked={saved}
                disabled={safetyBackup !== preview.revision}
                onChange={(event) => setSaved(event.target.checked)}
              />
              我已下载并保存当前数据的备份
            </label>
            {safetyBackup !== preview.revision ? (
              <p className="help-text">
                请先使用上方按钮备份当前数据，再重新校验文件。
              </p>
            ) : null}
            <button
              className="button primary"
              type="button"
              disabled={!saved || safetyBackup !== preview.revision || app.busy}
              onClick={() => setConfirm(true)}
            >
              整体替换密码库
            </button>
          </section>
        ) : null}
      </section>
      {confirm && preview ? (
        <ConfirmDialog
          errorMessage={app.notice}
          title="整体替换密码库？"
          confirm="确认替换"
          busy={app.busy}
          onClose={() => setConfirm(false)}
          onConfirm={() => {
            void app.run(
              async (current) => {
                await app.service.authorize(master, current);
                return app.service.replace(
                  preview.data,
                  preview.revision,
                  app.scenario,
                  current,
                );
              },
              (result) => {
                app.updateData(result);
                setPreview(null);
                setConfirm(false);
                setSaved(false);
                setSafetyBackup(null);
                app.setNotice("备份恢复完成，账号、文件夹和回收站已整体替换。");
              },
            );
          }}
        >
          <p>
            当前数据将由这份备份整体替换。请确认你已保存当前备份。任何校验或写入失败都不会改变现有数据。
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
