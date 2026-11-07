import {
  Download,
  KeyRound,
  LockKeyhole,
  LogOut,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { csvFor } from "../../core/domain/vault";
import type { DemoController } from "../session/use-demo-session";
import { ConfirmDialog, downloadFile, PasswordField } from "./shared";

export function Settings({ app }: { app: DemoController }) {
  const [master, setMaster] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keySaved, setKeySaved] = useState(false);
  const [csvConfirm, setCsvConfirm] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  if (app.phase.kind !== "unlocked") return null;
  const data = app.phase.data;
  return (
    <section className="settings-page">
      <div className="page-heading">
        <h1>设置与安全</h1>
        <p>管理当前演示账户和密码库偏好。</p>
      </div>
      <section className="settings-section">
        <div>
          <h2>外观</h2>
          <p>浅色与深色主题会保存在当前浏览器。</p>
        </div>
        <fieldset className="segmented" aria-label="主题">
          <button
            type="button"
            aria-pressed={app.theme === "light"}
            onClick={() => app.setTheme("light")}
          >
            浅色
          </button>
          <button
            type="button"
            aria-pressed={app.theme === "dark"}
            onClick={() => app.setTheme("dark")}
          >
            深色
          </button>
        </fieldset>
      </section>
      <section className="settings-section">
        <div>
          <h2>自动锁定</h2>
          <p>闲置后清除当前明文和未保存草稿。</p>
        </div>
        <label className="field compact">
          闲置时长
          <select
            value={app.idleMinutes}
            onChange={(event) => app.setIdleMinutes(Number(event.target.value))}
          >
            <option value={1}>1 分钟</option>
            <option value={5}>5 分钟</option>
            <option value={15}>15 分钟</option>
          </select>
        </label>
      </section>
      <section className="settings-section vertical">
        <div>
          <h2>修改主密码</h2>
          <p>修改后需要重新解锁。演示数据保持不变。</p>
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (next !== confirmation) {
              app.setNotice("两次新主密码不一致。");
              return;
            }
            void app.run(
              (current) => app.service.changeMaster(master, next, current),
              () => {
                setMaster("");
                setNext("");
                setConfirmation("");
                app.lock();
                app.setNotice("主密码已更新，请使用新主密码解锁。");
              },
            );
          }}
        >
          <PasswordField
            label="当前主密码"
            value={master}
            onChange={setMaster}
          />
          <PasswordField
            label="新主密码"
            value={next}
            onChange={setNext}
            minLength={8}
          />
          <PasswordField
            label="确认新主密码"
            value={confirmation}
            onChange={setConfirmation}
            minLength={8}
          />
          <button
            type="submit"
            className="button secondary"
            disabled={app.busy}
          >
            <LockKeyhole size={14} />
            更新主密码
          </button>
        </form>
      </section>
      <section className="settings-section vertical">
        <div>
          <h2>恢复密钥</h2>
          <p>保存并确认新密钥后，旧密钥将不再用于当前演示库的恢复。</p>
        </div>
        <button
          className="button secondary"
          type="button"
          onClick={() => {
            setNewKey(`DEMO-${crypto.randomUUID().toUpperCase()}`);
            setMaster("");
            setKeySaved(false);
          }}
        >
          <RefreshCw size={14} />
          重新生成恢复密钥
        </button>
        {newKey ? (
          <form
            className="settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!keySaved) return;
              void app.run(
                (current) =>
                  app.service.replaceRecovery(master, newKey, current),
                () => {
                  setNewKey(null);
                  setMaster("");
                  app.setNotice(
                    "恢复密钥已更新。旧密钥不再作为当前服务的有效恢复路径，历史副本无法收回。",
                  );
                },
              );
            }}
          >
            <div className="recovery-code">{newKey}</div>
            <PasswordField
              label="验证主密码"
              value={master}
              onChange={setMaster}
            />
            <label className="check-field">
              <input
                type="checkbox"
                checked={keySaved}
                onChange={(event) => setKeySaved(event.target.checked)}
                required
              />
              我已保存新恢复密钥
            </label>
            <div className="button-row">
              <button
                type="submit"
                className="button primary"
                disabled={app.busy || !keySaved}
              >
                <KeyRound size={14} />
                确认更新恢复密钥
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => setNewKey(null)}
              >
                取消更新
              </button>
            </div>
          </form>
        ) : null}
      </section>
      <section className="settings-section">
        <div>
          <h2>导出 CSV</h2>
          <p>导出未删除的账号。文件包含明文密码，请妥善保管。</p>
        </div>
        <button
          className="button secondary"
          type="button"
          onClick={() => {
            setMaster("");
            setCsvConfirm(true);
          }}
        >
          <Download size={14} />
          导出 CSV
        </button>
      </section>
      <section className="settings-section">
        <div>
          <h2>退出所有设备</h2>
          <p>清除本页会话，并通知其他演示标签页锁定。</p>
        </div>
        <button className="button secondary" type="button" onClick={app.logout}>
          <LogOut size={14} />
          退出所有设备
        </button>
      </section>
      <section className="settings-section danger-section">
        <div>
          <h2>删除账户</h2>
          <p>
            先导出需要的数据。此处只模拟在线删除，正式备份清除政策将在上线前确定。
          </p>
        </div>
        <button
          className="button danger-outline"
          type="button"
          onClick={() => {
            setMaster("");
            setDeleteText("");
            setDeleteConfirm(true);
          }}
        >
          <Trash2 size={14} />
          删除演示账户
        </button>
      </section>
      {csvConfirm ? (
        <ConfirmDialog
          errorMessage={app.notice}
          title="导出明文 CSV？"
          confirm="确认导出 CSV"
          busy={app.busy}
          onClose={() => setCsvConfirm(false)}
          onConfirm={() => {
            void app.run(
              async (current) => {
                await app.service.authorize(master, current);
                return csvFor(data);
              },
              (content) => {
                downloadFile(
                  "keyora-demo.csv",
                  content,
                  "text/csv;charset=utf-8",
                );
                setMaster("");
                setCsvConfirm(false);
                app.setNotice("CSV 已导出。文件包含明文秘密。");
              },
            );
          }}
        >
          <p>文件不受密码保护。请勿上传到公共位置。</p>
          <PasswordField
            label="验证主密码"
            value={master}
            onChange={setMaster}
          />
        </ConfirmDialog>
      ) : null}
      {deleteConfirm ? (
        <ConfirmDialog
          errorMessage={app.notice}
          title="删除演示账户？"
          confirm="永久删除账户"
          busy={app.busy}
          onClose={() => setDeleteConfirm(false)}
          onConfirm={() => {
            if (deleteText !== "删除") {
              app.setNotice("请输入“删除”以确认。");
              return;
            }
            void app.run(
              async (current) => {
                await app.service.authorize(master, current);
                app.service.clear();
              },
              () => {
                app.deleted.current = true;
                app.logout();
                app.setNotice(
                  "演示账户已删除。服务端备份与下载副本不等于在线数据，重置演示可以重新开始。",
                );
              },
            );
          }}
        >
          <p>
            本次演示中的账号和文件夹将被清空。已经下载或复制的数据无法收回。
          </p>
          <PasswordField
            label="验证主密码"
            value={master}
            onChange={setMaster}
          />
          <label className="field">
            输入“删除”确认
            <input
              value={deleteText}
              onChange={(event) => setDeleteText(event.target.value)}
              autoComplete="off"
            />
          </label>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
