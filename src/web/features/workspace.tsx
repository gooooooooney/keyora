import {
  ArrowLeft,
  Check,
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
} from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useMatch, useNavigate } from "react-router";
import {
  type FolderColor,
  folderColors,
  RETENTION_MS,
  selectRecords,
  type VaultFolder,
  type VaultRecord,
  type VaultScope,
} from "../../core/domain/vault";
import { useEditorDrawerDirection } from "../hooks/use-editor-drawer-direction";
import type { DemoController } from "../session/use-demo-session";
import { Drawer, DrawerContent } from "../ui/drawer";
import { Backup } from "./backup";
import { DevicePreview } from "./device";
import { RecordEditor } from "./editor";
import { FolderActions, FolderEditor } from "./folder-editor";
import { Settings } from "./settings";
import { ConfirmDialog } from "./shared";
import { VaultRecordTable } from "./vault/record-table";

export function Workspace({ app }: { app: DemoController }) {
  const [scope, setScope] = useState<VaultScope>("all");
  const [query, setQuery] = useState("");
  const [tableReset, setTableReset] = useState(0);
  const [folderEditor, setFolderEditor] = useState<
    | { kind: "create" }
    | { kind: "rename-folder"; id: string; name: string; color?: FolderColor }
    | null
  >(null);
  const [folderName, setFolderName] = useState("");
  const [folderColor, setFolderColor] = useState<FolderColor>("default");
  const editorDrawerDirection = useEditorDrawerDirection();
  const [editing, setEditing] = useState<{ record?: VaultRecord } | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [discardEditing, setDiscardEditing] = useState(false);
  const [confirmation, setConfirmation] = useState<
    | { kind: "purge"; record: VaultRecord }
    | { kind: "folder"; id: string; name: string }
    | null
  >(null);
  const location = useLocation();
  const navigate = useNavigate();
  const detailMatch = useMatch("/vault/items/:id");
  const isSettings = location.pathname === "/settings";
  const isBackup = location.pathname === "/backup";
  const isDevice = location.pathname === "/device";
  if (app.phase.kind !== "unlocked") return null;
  const data = app.phase.data;
  const selected = data.records.find(
    (record) => record.id === detailMatch?.params.id,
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
  function createFolder() {
    app.setNotice("");
    setFolderName("");
    setFolderColor("default");
    setFolderEditor({ kind: "create" });
  }
  function closeFolderEditor() {
    setFolderEditor(null);
    setFolderName("");
  }
  function editFolder(folder: VaultFolder) {
    app.setNotice("");
    setFolderName(folder.name);
    setFolderColor(folder.color ?? "default");
    setFolderEditor({
      kind: "rename-folder",
      id: folder.id,
      name: folder.name,
      color: folder.color,
    });
  }
  function deleteFolder(folder: VaultFolder) {
    setConfirmation({ kind: "folder", id: folder.id, name: folder.name });
  }
  function saveFolder() {
    if (!folderEditor) return;
    const creating = folderEditor.kind === "create";
    mutate(
      creating
        ? { type: "add-folder", name: folderName, color: folderColor }
        : {
            type: "rename-folder",
            id: folderEditor.id,
            name: folderName,
            color: folderColor,
          },
      creating ? "文件夹已创建。" : "文件夹已更新。",
      closeFolderEditor,
    );
  }
  function trashRecord(record: VaultRecord) {
    mutate({ type: "trash", id: record.id }, "账号已移至回收站。", () =>
      navigate("/vault"),
    );
  }
  function openEditor(record?: VaultRecord) {
    setEditing({ record });
    setEditorDirty(false);
  }
  function closeEditing() {
    setEditing(null);
    setEditorDirty(false);
  }
  function requestCloseEditing() {
    if (editorDirty) setDiscardEditing(true);
    else closeEditing();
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
            onClick={createFolder}
          >
            <Plus size={15} />
          </button>
        </div>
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
                <Folder
                  size={15}
                  color={item.color ? folderColors[item.color].hex : undefined}
                />
                {item.name}
                <span>
                  {
                    active.filter((record) => record.folderId === item.id)
                      .length
                  }
                </span>
              </button>
              <FolderActions
                name={item.name}
                disabled={app.busy}
                onEdit={() => editFolder(item)}
                onDelete={() => deleteFolder(item)}
              />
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
            onClick={createFolder}
          >
            <FolderPlus size={17} />
          </button>
        </nav>
        {isDevice ? (
          <DevicePreview app={app} />
        ) : isSettings ? (
          <Settings app={app} />
        ) : isBackup ? (
          <Backup app={app} />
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
                  <div className="mobile-folder-actions">
                    <FolderActions
                      name={folder.name}
                      disabled={app.busy}
                      onEdit={() => editFolder(folder)}
                      onDelete={() => deleteFolder(folder)}
                    />
                  </div>
                ) : null}
                {scope !== "trash" ? (
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => openEditor()}
                  >
                    <Plus size={15} />
                    新增账号
                  </button>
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
                  <VaultRecordTable
                    key={JSON.stringify([scope, query, tableReset])}
                    records={records}
                    folders={data.folders}
                    busy={app.busy}
                    selectedId={selected?.id}
                    renderName={(record, name) => (
                      <Link
                        className="vault-table-name"
                        to={`/vault/items/${record.id}`}
                        aria-current={
                          selected?.id === record.id ? "page" : undefined
                        }
                        aria-disabled={app.busy}
                        onClick={(event) => {
                          if (app.busy) event.preventDefault();
                        }}
                      >
                        {name}
                      </Link>
                    )}
                    onView={(record) => navigate(`/vault/items/${record.id}`)}
                    onEdit={openEditor}
                    onTrash={trashRecord}
                    onPurge={(record) =>
                      setConfirmation({ kind: "purge", record })
                    }
                    onCopy={(record, field) => {
                      void copyDemoRecord(app, record, field, () => {});
                    }}
                  />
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
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => openEditor()}
                      >
                        新增首个账号
                      </button>
                    ) : null}
                  </div>
                )}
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
                  onEdit={() => openEditor(selected)}
                  onAction={(type) => {
                    if (type === "purge") {
                      setConfirmation({ kind: "purge", record: selected });
                      return;
                    }
                    if (type === "trash") {
                      trashRecord(selected);
                      return;
                    }
                    mutate(
                      { type, id: selected.id },
                      type === "restore" ? "账号已恢复。" : "收藏已更新。",
                      () => {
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
      <Drawer
        open={editing !== null}
        swipeDirection={editorDrawerDirection}
        showSwipeHandle={editorDrawerDirection === "down"}
        onOpenChange={(open) => {
          if (!open) requestCloseEditing();
        }}
      >
        <DrawerContent className="vault-drawer editor-drawer">
          {editing && (
            <RecordEditor
              key={editing.record?.id ?? "new"}
              app={app}
              record={editing.record}
              onDirtyChange={setEditorDirty}
              onDone={(id) => {
                const isNew = !editing.record;
                closeEditing();
                if (isNew) {
                  setScope("all");
                  setQuery("");
                  setTableReset((count) => count + 1);
                }
                navigate(id ? `/vault/items/${id}` : "/vault");
              }}
            />
          )}
          {discardEditing && (
            <ConfirmDialog
              title="放弃未保存的修改？"
              confirm="放弃修改"
              onClose={() => setDiscardEditing(false)}
              onConfirm={() => {
                setDiscardEditing(false);
                // 丢弃草稿时一并取消在途保存，迟到的回复会被 epoch 守卫丢弃
                app.cancelPending();
                closeEditing();
              }}
            >
              <p>离开后，此表单中尚未保存的修改将丢失。</p>
            </ConfirmDialog>
          )}
        </DrawerContent>
      </Drawer>
      <FolderEditor
        mode={
          folderEditor
            ? folderEditor.kind === "create"
              ? "create"
              : "rename"
            : null
        }
        direction={editorDrawerDirection}
        name={folderName}
        color={folderColor}
        originalColor={
          folderEditor?.kind === "rename-folder"
            ? (folderEditor.color ?? "default")
            : "default"
        }
        onColorChange={setFolderColor}
        originalName={
          folderEditor?.kind === "rename-folder" ? folderEditor.name : undefined
        }
        busy={app.busy}
        feedback={
          app.notice && (
            <p role="status" className="mt-4 text-sm">
              {app.notice}
            </p>
          )
        }
        onChange={setFolderName}
        onClose={closeFolderEditor}
        onSave={saveFolder}
      />
    </main>
  );
}

async function copyDemoRecord(
  app: DemoController,
  record: VaultRecord,
  kind: "username" | "password",
  onCopied: () => void,
) {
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
      onCopied();
      app.setNotice(kind === "username" ? "用户名已复制。" : "密码已复制。");
    },
  );
}

function RecordDetail({
  app,
  record,
  folderName,
  onAction,
  onEdit,
}: {
  app: DemoController;
  record: VaultRecord;
  folderName: string;
  onAction: (action: "trash" | "restore" | "purge" | "favorite") => void;
  onEdit: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState<"username" | "password" | null>(null);
  function copy(kind: "username" | "password") {
    return copyDemoRecord(app, record, kind, () => setCopied(kind));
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
          <button
            type="button"
            className="button secondary"
            onClick={onEdit}
            disabled={app.busy}
          >
            编辑账号
          </button>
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
