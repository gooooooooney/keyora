import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Download,
  Folder,
  FolderPlus,
  KeyRound,
  Plus,
  Search,
  Settings2,
  Star,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useMatch, useNavigate } from "react-router";
import {
  RETENTION_MS,
  selectRecords,
  type VaultRecord,
  type VaultScope,
} from "../../core/domain/vault";
import type { DemoController } from "../session/use-demo-session";
import { Backup } from "./backup";
import { DevicePreview } from "./device";
import { RecordEditor } from "./editor";
import { Settings } from "./settings";
import { ConfirmDialog } from "./shared";

export function Workspace({ app }: { app: DemoController }) {
  const [scope, setScope] = useState<VaultScope>("all");
  const [query, setQuery] = useState("");
  const [newFolder, setNewFolder] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [confirmation, setConfirmation] = useState<
    | { kind: "purge"; record: VaultRecord }
    | { kind: "folder"; id: string; name: string }
    | null
  >(null);
  const location = useLocation();
  const navigate = useNavigate();
  const detailMatch = useMatch("/vault/items/:id");
  const editMatch = useMatch("/vault/items/:id/edit");
  const isNew = location.pathname === "/vault/new";
  const isSettings = location.pathname === "/settings";
  const isBackup = location.pathname === "/backup";
  const isDevice = location.pathname === "/device";
  if (app.phase.kind !== "unlocked") return null;
  const data = app.phase.data;
  const selected = data.records.find(
    (record) => record.id === detailMatch?.params.id,
  );
  const editing = data.records.find(
    (record) => record.id === editMatch?.params.id,
  );
  const records = selectRecords(data, scope, query);
  const active = data.records.filter((record) => record.deletedAt === null);
  const folder = scope.startsWith("folder:")
    ? data.folders.find((item) => `folder:${item.id}` === scope)
    : undefined;
  const title =
    scope === "favorites"
      ? "收藏"
      : scope === "trash"
        ? "回收站"
        : (folder?.name ?? "全部账号");
  function chooseScope(next: VaultScope) {
    setScope(next);
    setQuery("");
    navigate("/vault");
  }
  function mutate(
    command: Parameters<typeof app.service.mutate>[0],
    message: string,
    done?: () => void,
  ) {
    void app.run(
      (current) => app.service.mutate(command, app.scenario, current),
      (result) => {
        app.updateData(result);
        app.setNotice(message);
        done?.();
      },
    );
  }
  return (
    <main className="workspace">
      <aside className="sidebar" aria-label="密码库导航">
        <div className="space-label">
          <span className="avatar">L</span>
          <div>
            <strong>个人空间</strong>
            <span>{app.phase.email}</span>
          </div>
        </div>
        <nav className="side-nav" aria-label="分类">
          <button
            type="button"
            className={
              !isSettings && !isBackup && scope === "all"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => chooseScope("all")}
          >
            <KeyRound size={16} />
            全部账号<span>{active.length}</span>
          </button>
          <button
            type="button"
            className={
              !isSettings && !isBackup && scope === "favorites"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => chooseScope("favorites")}
          >
            <Star size={16} />
            收藏<span>{active.filter((record) => record.favorite).length}</span>
          </button>
          <button
            type="button"
            className={
              !isSettings && !isBackup && scope === "trash"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => chooseScope("trash")}
          >
            <Trash2 size={16} />
            回收站<span>{data.records.length - active.length}</span>
          </button>
        </nav>
        <div className="folder-heading">
          <span>文件夹</span>
          <button
            className="icon-button"
            type="button"
            aria-label="新建文件夹"
            onClick={() => setNewFolder(!newFolder)}
          >
            <Plus size={15} />
          </button>
        </div>
        {newFolder ? (
          <form
            className="folder-create"
            onSubmit={(event) => {
              event.preventDefault();
              mutate(
                { type: "add-folder", name: folderName },
                "文件夹已创建。",
                () => {
                  setFolderName("");
                  setNewFolder(false);
                },
              );
            }}
          >
            <input
              autoComplete="off"
              aria-label="文件夹名称"
              value={folderName}
              maxLength={80}
              onChange={(event) => setFolderName(event.target.value)}
              required
              placeholder="文件夹名称"
            />
            <button
              type="submit"
              className="icon-button"
              aria-label="创建文件夹"
              disabled={app.busy}
            >
              <Check size={16} />
            </button>
          </form>
        ) : null}
        <nav className="side-nav folders" aria-label="文件夹">
          {data.folders.map((item) => (
            <div className="folder-row" key={item.id}>
              <button
                type="button"
                className={
                  !isSettings && !isBackup && scope === `folder:${item.id}`
                    ? "nav-item active"
                    : "nav-item"
                }
                onClick={() => chooseScope(`folder:${item.id}`)}
              >
                <Folder size={15} />
                {item.name}
                <span>
                  {
                    active.filter((record) => record.folderId === item.id)
                      .length
                  }
                </span>
              </button>
              <button
                type="button"
                className="folder-remove icon-button"
                aria-label={`删除文件夹 ${item.name}`}
                onClick={() =>
                  setConfirmation({
                    kind: "folder",
                    id: item.id,
                    name: item.name,
                  })
                }
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Link
            className={isBackup ? "nav-item active" : "nav-item"}
            to="/backup"
          >
            <Download size={16} />
            备份与恢复
          </Link>
          <Link
            className={isSettings ? "nav-item active" : "nav-item"}
            to="/settings"
          >
            <Settings2 size={16} />
            设置与安全
          </Link>
          <p>所有操作仅作用于本次演示。</p>
        </div>
      </aside>
      <div className="workspace-content">
        <nav className="mobile-nav" aria-label="手机导航">
          <select
            aria-label="手机分类"
            value={isSettings ? "settings" : isBackup ? "backup" : scope}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "settings" || value === "backup") {
                navigate(`/${value}`);
                return;
              }
              if (value === "all" || value === "favorites" || value === "trash")
                chooseScope(value);
              else {
                const found = data.folders.find(
                  (item) => `folder:${item.id}` === value,
                );
                if (found) chooseScope(`folder:${found.id}`);
              }
            }}
          >
            <option value="all">全部账号</option>
            <option value="favorites">收藏</option>
            <option value="trash">回收站</option>
            {data.folders.map((item) => (
              <option key={item.id} value={`folder:${item.id}`}>
                {item.name}
              </option>
            ))}
            <option value="backup">备份与恢复</option>
            <option value="settings">设置与安全</option>
          </select>
          <button
            className="icon-button"
            type="button"
            aria-label="手机新建文件夹"
            onClick={() => setNewFolder(!newFolder)}
          >
            <FolderPlus size={17} />
          </button>
          {newFolder ? (
            <form
              className="folder-create mobile-folder-create"
              onSubmit={(event) => {
                event.preventDefault();
                mutate(
                  { type: "add-folder", name: folderName },
                  "文件夹已创建。",
                  () => {
                    setFolderName("");
                    setNewFolder(false);
                  },
                );
              }}
            >
              <input
                aria-label="手机文件夹名称"
                value={folderName}
                maxLength={80}
                onChange={(event) => setFolderName(event.target.value)}
                required
              />
              <button
                type="submit"
                className="icon-button"
                aria-label="手机创建文件夹"
              >
                <Check size={16} />
              </button>
            </form>
          ) : null}
        </nav>
        {isDevice ? (
          <DevicePreview app={app} />
        ) : isSettings ? (
          <Settings app={app} />
        ) : isBackup ? (
          <Backup app={app} />
        ) : isNew || editMatch ? (
          editing || isNew ? (
            <RecordEditor
              key={editing?.id ?? "new"}
              app={app}
              record={editing}
              onDone={(id) => navigate(id ? `/vault/items/${id}` : "/vault")}
            />
          ) : (
            <div className="empty-state">
              <h1>此账号不存在</h1>
              <Link to="/vault" className="text-button">
                返回密码库
              </Link>
            </div>
          )
        ) : (
          <>
            <div className="vault-heading">
              <div>
                <h1>
                  {title}
                  <span className="count-badge">{records.length}</span>
                </h1>
                <p>
                  {scope === "trash"
                    ? "删除的账号保留 30 天，之后自动清除。"
                    : "集中整理，随时取用。"}
                </p>
              </div>
              <div className="button-row">
                {folder ? (
                  <button
                    type="button"
                    className="button secondary folder-delete-action"
                    onClick={() =>
                      setConfirmation({
                        kind: "folder",
                        id: folder.id,
                        name: folder.name,
                      })
                    }
                  >
                    删除文件夹
                  </button>
                ) : null}
                {scope !== "trash" ? (
                  <Link className="button primary" to="/vault/new">
                    <Plus size={15} />
                    新增账号
                  </Link>
                ) : null}
              </div>
            </div>
            <div
              className={`vault-panels ${detailMatch ? "has-selection" : ""}`}
            >
              <section className="record-list" aria-label="账号列表">
                <div className="search-wrap">
                  <Search size={16} />
                  <input
                    type="search"
                    aria-label="搜索账号"
                    placeholder="搜索名称、网址、用户名…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  <kbd>/</kbd>
                </div>
                {records.length ? (
                  <ul>
                    {records.map((record) => (
                      <li key={record.id}>
                        <Link
                          className={
                            record.id === selected?.id
                              ? "record-link selected"
                              : "record-link"
                          }
                          to={`/vault/items/${record.id}`}
                          aria-disabled={app.busy}
                          onClick={(event) => {
                            if (app.busy) event.preventDefault();
                          }}
                          aria-current={
                            record.id === selected?.id ? "page" : undefined
                          }
                        >
                          <span className="record-avatar">
                            {record.name.slice(0, 1)}
                          </span>
                          <span className="record-summary">
                            <strong>{record.name}</strong>
                            <span>
                              {record.username ||
                                record.website ||
                                "未填写用户名"}
                            </span>
                          </span>
                          {record.favorite ? (
                            <Star
                              className="list-star"
                              size={12}
                              fill="currentColor"
                            />
                          ) : null}
                          <ChevronRight size={14} className="record-chevron" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state">
                    <Search size={24} />
                    <h2>
                      {query
                        ? "没有找到匹配的账号"
                        : scope === "trash"
                          ? "回收站为空"
                          : "这里还没有账号"}
                    </h2>
                    <p>
                      {query
                        ? "试试其他名称、网址或用户名。"
                        : "新增一个示例账号，开始整理。"}
                    </p>
                    {query ? (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setQuery("")}
                      >
                        清除搜索
                      </button>
                    ) : scope !== "trash" ? (
                      <Link className="button secondary" to="/vault/new">
                        新增首个账号
                      </Link>
                    ) : null}
                  </div>
                )}
                <div className="list-footer">
                  <span>{records.length} 条记录</span>
                  <span>本地演示</span>
                </div>
              </section>
              {selected ? (
                <RecordDetail
                  key={`${selected.id}:${selected.revision}`}
                  app={app}
                  record={selected}
                  folderName={
                    data.folders.find((item) => item.id === selected.folderId)
                      ?.name ?? "未分类"
                  }
                  onAction={(type) => {
                    if (type === "purge") {
                      setConfirmation({ kind: "purge", record: selected });
                      return;
                    }
                    mutate(
                      { type, id: selected.id },
                      type === "trash"
                        ? "账号已移至回收站。"
                        : type === "restore"
                          ? "账号已恢复。"
                          : "收藏已更新。",
                      () => {
                        if (type === "trash") navigate("/vault");
                        if (type === "restore") setScope("all");
                      },
                    );
                  }}
                />
              ) : (
                <section className="detail-placeholder">
                  <KeyRound size={28} strokeWidth={1.4} />
                  <h2>{detailMatch ? "此账号已不存在" : "选择一个账号"}</h2>
                  <p>
                    {detailMatch
                      ? "返回列表选择其他记录。"
                      : "查看详情，或添加一个新的账号。"}
                  </p>
                  {detailMatch ? (
                    <Link to="/vault" className="text-button">
                      返回账号列表
                    </Link>
                  ) : null}
                </section>
              )}
            </div>
          </>
        )}
      </div>
      {confirmation ? (
        <ConfirmDialog
          errorMessage={app.notice}
          title={
            confirmation.kind === "purge"
              ? "永久删除账号？"
              : `删除文件夹“${confirmation.name}”？`
          }
          confirm={confirmation.kind === "purge" ? "永久删除" : "删除文件夹"}
          busy={app.busy}
          onClose={() => setConfirmation(null)}
          onConfirm={() => {
            if (confirmation.kind === "purge")
              mutate(
                { type: "purge", id: confirmation.record.id },
                "账号已永久删除。",
                () => {
                  setConfirmation(null);
                  navigate("/vault");
                },
              );
            else
              mutate(
                { type: "delete-folder", id: confirmation.id },
                "文件夹已删除，账号已转为未分类。",
                () => {
                  setConfirmation(null);
                  chooseScope("all");
                },
              );
          }}
        >
          <p>
            {confirmation.kind === "purge"
              ? `“${confirmation.record.name}”将无法从回收站恢复。`
              : "文件夹中的账号不会被删除，将转为未分类。"}
          </p>
        </ConfirmDialog>
      ) : null}
    </main>
  );
}

function RecordDetail({
  app,
  record,
  folderName,
  onAction,
}: {
  app: DemoController;
  record: VaultRecord;
  folderName: string;
  onAction: (action: "trash" | "restore" | "purge" | "favorite") => void;
}) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState<"username" | "password" | null>(null);
  async function copy(kind: "username" | "password") {
    await app.run(
      async (current) => {
        if (app.scenario === "copy-failed")
          throw new Error("复制失败：剪贴板权限被拒绝。请允许权限后重试。");
        if (!navigator.clipboard)
          throw new Error("当前浏览器不支持剪贴板，请主动显示后手动复制。");
        if (!current()) return;
        try {
          await navigator.clipboard.writeText(record[kind]);
        } catch {
          throw new Error("复制失败，请检查浏览器剪贴板权限。");
        }
      },
      () => {
        setCopied(kind);
        app.setNotice(kind === "username" ? "用户名已复制。" : "密码已复制。");
      },
    );
  }
  return (
    <section className="record-detail" aria-label="账号详情">
      <Link to="/vault" className="back-link">
        <ArrowLeft size={15} />
        返回账号列表
      </Link>
      <div className="detail-title">
        <span className="record-avatar large">{record.name.slice(0, 1)}</span>
        <div>
          <h2>{record.name}</h2>
          <span className="detail-domain">
            {record.website.replace(/^https?:\/\//, "") || "未填写网址"}
          </span>
        </div>
        <button
          type="button"
          className="icon-button favorite-button"
          aria-label={record.favorite ? "取消收藏" : "收藏账号"}
          aria-pressed={record.favorite}
          disabled={app.busy}
          onClick={() => onAction("favorite")}
        >
          <Star size={18} fill={record.favorite ? "currentColor" : "none"} />
        </button>
      </div>
      {record.deletedAt !== null ? (
        <div className="inline-note">
          <p>
            回收站中，约{" "}
            {Math.max(
              0,
              Math.ceil(
                (record.deletedAt + RETENTION_MS - Date.now()) / 86400000,
              ),
            )}{" "}
            天后自动清除。
          </p>
          <div className="button-row">
            <button
              className="button secondary"
              type="button"
              disabled={app.busy}
              onClick={() => onAction("restore")}
            >
              <Undo2 size={14} />
              恢复账号
            </button>
            <button
              className="button danger-outline"
              type="button"
              disabled={app.busy}
              onClick={() => onAction("purge")}
            >
              永久删除账号
            </button>
          </div>
        </div>
      ) : (
        <div className="detail-toolbar">
          <Link
            to={`/vault/items/${record.id}/edit`}
            className="button secondary"
          >
            编辑账号
          </Link>
          <button
            type="button"
            className="icon-button"
            aria-label="移至回收站"
            disabled={app.busy}
            onClick={() => onAction("trash")}
          >
            <Trash2 size={16} />
          </button>
        </div>
      )}
      <dl className="detail-fields">
        <div>
          <dt>用户名或邮箱</dt>
          <dd>
            <span>{record.username || "未填写"}</span>
            <button
              type="button"
              className="icon-button"
              aria-label="复制用户名"
              disabled={!record.username || app.busy}
              onClick={() => void copy("username")}
            >
              {copied === "username" ? <Check size={15} /> : <Copy size={15} />}
            </button>
          </dd>
        </div>
        <div>
          <dt>密码</dt>
          <dd>
            <span className={visible ? "secret-value" : "masked-value"}>
              {visible ? record.password : "••••••••••••"}
            </span>
            <div className="field-actions">
              <button
                type="button"
                className="text-button"
                onClick={() => setVisible(!visible)}
              >
                {visible ? "隐藏密码" : "显示密码"}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="复制密码"
                disabled={app.busy}
                onClick={() => void copy("password")}
              >
                {copied === "password" ? (
                  <Check size={15} />
                ) : (
                  <Copy size={15} />
                )}
              </button>
            </div>
          </dd>
        </div>
        <div>
          <dt>网址</dt>
          <dd>{record.website || "未填写"}</dd>
        </div>
        <div>
          <dt>文件夹</dt>
          <dd>{folderName}</dd>
        </div>
        <div>
          <dt>备注</dt>
          <dd className="notes-value">{record.notes || "暂无备注"}</dd>
        </div>
      </dl>
      <div className="detail-footer">
        <span>版本 {record.revision}</span>
        <span>虚构账号 · 仅用于演示</span>
      </div>
    </section>
  );
}
