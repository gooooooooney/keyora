import {
  Archive,
  ArrowLeft,
  Copy,
  Fingerprint,
  Folder,
  FolderPlus,
  LockKeyhole,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Star,
  Sun,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  OpenVaultView,
  VaultIntent,
} from "../../../contracts/vault-worker";
import { objectIdSchema } from "../../../core/crypto/protocol";
import {
  type FolderColor,
  folderColors,
  RETENTION_MS,
  type RecordDraft,
  selectRecords,
  type VaultFolder,
  type VaultRecord,
  type VaultScope,
} from "../../../core/domain/vault";
import { useEditorDrawerDirection } from "../../hooks/use-editor-drawer-direction";
import { withBiometricLabel } from "../../session/biometrics";
import { idlePresets } from "../../session/preferences";
import {
  useVaultSession,
  type VaultController,
} from "../../session/use-vault-session";
import { Drawer, DrawerContent } from "../../ui/drawer";
import { useNoticeToast } from "../../ui/sonner";
import { FolderActions, FolderEditor } from "../folder-editor";
import { ConfirmDialog } from "../shared";
import { VaultAccountDeletion } from "./account-deletion";
import { VaultBackupExport } from "./backup-export";
import { VaultBackupRestore } from "./backup-restore";
import { VaultBrowserImport } from "./browser-import";
import { type EditorState, VaultRecordEditor } from "./editor";
import { VaultEntry } from "./entry";
import { VaultKeyChange } from "./key-change";
import { VaultRecordTable } from "./record-table";

function draftFor(record?: VaultRecord): RecordDraft {
  return {
    name: record?.name ?? "",
    username: record?.username ?? "",
    password: record?.password ?? "",
    website: record?.website ?? "",
    notes: record?.notes ?? "",
    folderId: record?.folderId ?? null,
    favorite: record?.favorite ?? false,
  };
}

/** 保存结果不明时的核对/重试操作。编辑器 Drawer 打开时同步渲染进 Drawer，避免被遮罩挡住。 */
function VaultUncertainActions({ app }: { app: VaultController }) {
  return (
    <section className="vault-uncertain" aria-label="保存结果待确认">
      <h2>保存结果尚未确认</h2>
      <p>你的修改仍保留。请先核对结果，或重试原请求，避免重复保存。</p>
      <div className="button-row">
        <button
          className="button secondary"
          type="button"
          disabled={app.busy}
          onClick={() =>
            void app
              .perform({ kind: "reconcile", retry: false }, "保存结果已确认。")
              .then((reply) => {
                if (reply?.kind === "result") app.signalUpdate();
              })
          }
        >
          核对保存结果
        </button>
        <button
          className="button primary"
          type="button"
          disabled={app.busy}
          onClick={() =>
            void app
              .perform({ kind: "reconcile", retry: true }, "保存结果已确认。")
              .then((reply) => {
                if (reply?.kind === "result") app.signalUpdate();
              })
          }
        >
          重试原请求
        </button>
      </div>
    </section>
  );
}

export function VaultSurface({
  email,
  offlineMode = false,
  onOnlineRecovered,
}: {
  email: string;
  offlineMode?: boolean;
  onOnlineRecovered?: () => void;
}) {
  const app = useVaultSession(email, { offlineMode });
  useNoticeToast(app.notice);
  const unknown =
    (app.view.kind === "open" || app.view.kind === "recovery") &&
    app.view.write === "unknown";
  const offlineSavedAt = app.offlineSavedAt;
  const isOffline = offlineSavedAt !== null;
  const refreshing = app.refreshing;
  return (
    <section className="vault-surface">
      <div className="vault-tools">
        <p>技术验证阶段，请勿保存真实密码</p>
        <div className="button-row">
          <label className="vault-idle">
            闲置锁定
            <select
              aria-label="闲置锁定时间"
              value={app.idleMinutes}
              onChange={(event) =>
                app.setIdleMinutes(Number(event.target.value))
              }
            >
              {idlePresets.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} 分钟
                </option>
              ))}
              {!idlePresets.includes(app.idleMinutes) &&
                app.idleMinutes > 0 && (
                  <option value={app.idleMinutes}>
                    {app.idleMinutes} 分钟（自定义）
                  </option>
                )}
              <option value={0}>不自动锁定</option>
            </select>
          </label>
          <button
            type="button"
            className="icon-button"
            aria-label={app.theme === "light" ? "切换深色主题" : "切换浅色主题"}
            onClick={() =>
              app.setTheme(app.theme === "light" ? "dark" : "light")
            }
          >
            {app.theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          {(app.view.kind === "open" || app.view.kind === "absent") && (
            <VaultAccountDeletion
              app={app}
              hasVault={app.view.kind === "open"}
              disabled={isOffline}
            />
          )}
          {app.view.kind === "open" && app.biometric.capability.available && (
            <button
              type="button"
              className="button secondary small"
              disabled={app.busy}
              onClick={() =>
                void (app.biometric.enrolled
                  ? app.biometric.disable()
                  : app.biometric.enable())
              }
            >
              <Fingerprint size={14} aria-hidden="true" />
              {app.biometric.enrolled
                ? withBiometricLabel("关闭", app.biometric.capability.label)
                : withBiometricLabel("启用", app.biometric.capability.label)}
            </button>
          )}
          {app.canLock() && (
            <button
              type="button"
              className="button secondary small"
              onClick={() => app.lock()}
            >
              <LockKeyhole size={14} />
              锁定
            </button>
          )}
        </div>
      </div>
      {offlineSavedAt !== null && (
        <p className="form-error" role="status">
          离线模式：当前显示的是 {new Date(offlineSavedAt).toLocaleString()}
          同步的快照。查看和搜索不受影响，联网刷新后才能保存修改。
          <button
            className="text-button"
            type="button"
            disabled={app.busy}
            aria-busy={refreshing}
            onClick={() => {
              void app
                .perform({
                  kind: "refresh",
                  cleanup: false,
                  accountEmail: email,
                })
                .then((reply) => {
                  if (reply?.kind === "result") {
                    if (reply.offline) {
                      app.setNotice("网络不可用，当前仍显示本机内容。");
                    } else {
                      app.setNotice("已同步最新版本。");
                      onOnlineRecovered?.();
                    }
                  }
                });
            }}
          >
            <RefreshCw
              size={14}
              aria-hidden="true"
              className={refreshing ? "motion-safe:animate-spin" : undefined}
            />
            {refreshing ? "正在同步…" : "立即刷新同步"}
          </button>
        </p>
      )}
      {unknown && <VaultUncertainActions app={app} />}
      {app.view.kind === "open" &&
        app.biometric.pendingSetup &&
        !app.biometric.enrolled &&
        app.biometric.capability.available && (
          <section
            className="vault-biometric-banner"
            aria-label={withBiometricLabel(
              "",
              app.biometric.capability.label,
              "快速解锁设置",
            )}
          >
            <div className="vault-biometric-banner-copy">
              <h2>
                {withBiometricLabel(
                  "完成",
                  app.biometric.capability.label,
                  "快速解锁设置",
                )}
              </h2>
              <p>
                {withBiometricLabel(
                  "浏览器需要一次直接点击以调起",
                  app.biometric.capability.label,
                )}
                。绑定后，下次解锁无需重新输入主密码。
              </p>
            </div>
            <div className="button-row">
              <button
                type="button"
                className="button primary small"
                disabled={app.busy}
                onClick={() => void app.biometric.enable()}
              >
                <Fingerprint size={14} aria-hidden="true" />
                {withBiometricLabel("立即启用", app.biometric.capability.label)}
              </button>
              <button
                type="button"
                className="button secondary small"
                disabled={app.busy}
                onClick={() => app.biometric.dismissPrompt()}
              >
                暂不启用
              </button>
            </div>
          </section>
        )}
      {app.view.kind === "open" ? (
        <VaultWorkspace
          key={app.epoch}
          app={app}
          view={app.view}
          email={email}
          onOnlineRecovered={onOnlineRecovered}
        />
      ) : (
        <VaultEntry
          key={`${app.epoch}:${app.view.kind}`}
          app={app}
          email={email}
        />
      )}
    </section>
  );
}

function VaultWorkspace({
  app,
  view,
  email,
  onOnlineRecovered,
}: {
  app: VaultController;
  view: OpenVaultView;
  email: string;
  onOnlineRecovered?: () => void;
}) {
  const [scope, setScope] = useState<VaultScope>("all");
  const [query, setQuery] = useState("");
  const [tableReset, setTableReset] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const editorDrawerDirection = useEditorDrawerDirection();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [folderEditor, setFolderEditor] = useState<
    { kind: "create" } | Extract<VaultIntent, { kind: "rename-folder" }> | null
  >(null);
  const [folderName, setFolderName] = useState("");
  const [folderColor, setFolderColor] = useState<FolderColor>("default");
  const [confirmation, setConfirmation] = useState<
    | null
    | { kind: "purge"; record: VaultRecord }
    | { kind: "folder"; id: string; name: string; revision: number }
    | { kind: "discard"; proceed: () => void }
  >(null);
  const search = useRef<HTMLInputElement>(null);
  const pendingEditor = useRef<EditorState | null>(null);
  const current = editor
    ? view.data.records.find(
        (record) => record.id === editor.id && record.deletedAt === null,
      )
    : undefined;
  const conflict =
    editor !== null &&
    (editor.conflict ||
      editor.baseGenerationId !== view.generationId ||
      editor.baseKeyRevision !== view.keyRevision ||
      (current?.revision ?? null) !== editor.baseRevision);
  const unknown = view.write === "unknown";
  const isOffline = app.offlineSavedAt !== null;
  const selected = view.data.records.find((record) => record.id === selectedId);
  const records = selectRecords(view.data, scope, query);
  const folder = scope.startsWith("folder:")
    ? view.data.folders.find((item) => `folder:${item.id}` === scope)
    : undefined;
  const title =
    scope === "favorites"
      ? "收藏"
      : scope === "trash"
        ? "回收站"
        : (folder?.name ?? "全部账号");
  useLayoutEffect(() => {
    app.markDirty(editor !== null || folderName.length > 0);
  }, [app, editor, folderName]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.key === "/" &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLSelectElement)
      ) {
        event.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (pendingEditor.current && !unknown && !app.busy) {
      const submitted = pendingEditor.current;
      const saved = view.data.records.find(
        (record) => record.id === submitted.id,
      );
      if (
        saved &&
        saved.revision > (submitted.baseRevision ?? 0) &&
        JSON.stringify(draftFor(saved)) === JSON.stringify(submitted.draft)
      ) {
        const isNew = submitted.baseRevision === null;
        pendingEditor.current = null;
        setEditor(null);
        setEditorDirty(false);
        setSelectedId(saved.id);
        setScope("all");
        if (isNew) {
          setQuery("");
          setTableReset((count) => count + 1);
        }
      }
    }
  }, [app, unknown, view]);
  function guarded(action: () => void) {
    if (app.busy) {
      app.setNotice("正在处理当前操作，请稍候。");
      return;
    }
    if (unknown) {
      app.setNotice("请先核对保存结果，或锁定清除当前内容。");
      return;
    }
    if (editor) setConfirmation({ kind: "discard", proceed: action });
    else action();
  }
  function closeEditor() {
    pendingEditor.current = null;
    setEditor(null);
    setEditorDirty(false);
  }
  // Drawer 的关闭不受 unknown 状态阻塞：关闭后 uncertain 面板仍在主区域可操作，
  // 后台同步也会恢复，避免“保存结果不明时既不能关闭也无法锁定”的死路。
  function requestCloseEditor() {
    if (editorDirty) setConfirmation({ kind: "discard", proceed: closeEditor });
    else closeEditor();
  }
  function chooseScope(next: VaultScope) {
    guarded(() => {
      closeEditor();
      setScope(next);
      setQuery("");
      setSelectedId(null);
      setRevealed(false);
    });
  }
  function openEditor(record?: VaultRecord) {
    guarded(() => {
      const id = record?.id ?? crypto.randomUUID();
      setEditor({
        id,
        baseRevision: record?.revision ?? null,
        baseGenerationId: view.generationId,
        baseKeyRevision: view.keyRevision,
        draft: draftFor(record),
        conflict: false,
      });
      setRevealed(false);
    });
  }
  async function save(draft: RecordDraft) {
    if (!editor || conflict || unknown) return;
    const submitted = { ...editor, draft };
    const token = app.epoch;
    pendingEditor.current = submitted;
    const reply = await app.perform(
      {
        kind: "apply",
        intent: {
          kind: "save-record",
          id: objectIdSchema.parse(submitted.id),
          baseRevision: submitted.baseRevision,
          baseGenerationId: submitted.baseGenerationId,
          baseKeyRevision: submitted.baseKeyRevision,
          draft: submitted.draft,
        },
      },
      "账号已保存。",
    );
    if (!app.isCurrent(token)) return;
    if (reply?.kind === "result") app.signalUpdate();
    if (pendingEditor.current !== submitted) return;
    if (reply?.kind === "result") {
      const isNew = submitted.baseRevision === null;
      closeEditor();
      setSelectedId(submitted.id);
      setScope("all");
      if (isNew) {
        setQuery("");
        setTableReset((count) => count + 1);
      }
    } else if (reply?.kind === "error" && reply.code === "conflict") {
      pendingEditor.current = null;
      setEditor((previous) =>
        previous ? { ...previous, conflict: true } : previous,
      );
    } else if (reply?.kind === "error" && reply.code !== "unknown")
      pendingEditor.current = null;
  }
  async function mutate(
    intent: Parameters<VaultController["perform"]>[0] & { kind: "apply" },
    message: string,
    done?: () => void,
  ) {
    const token = app.epoch;
    const reply = await app.perform(intent, message);
    if (!app.isCurrent(token)) return;
    if (reply?.kind === "result") {
      app.signalUpdate();
      done?.();
    }
  }
  async function copy(value: string, label: string) {
    const token = app.epoch;
    try {
      await navigator.clipboard.writeText(value);
      if (app.isCurrent(token)) app.setNotice(`${label}已复制。`);
    } catch {
      if (app.isCurrent(token))
        app.setNotice(`无法复制${label}，请检查浏览器权限后重试。`);
    }
  }
  function acceptRemote() {
    pendingEditor.current = null;
    if (!editor) return;
    if (!current) {
      closeEditor();
      setSelectedId(null);
      return;
    }
    setEditor({
      ...editor,
      baseRevision: current.revision,
      baseGenerationId: view.generationId,
      baseKeyRevision: view.keyRevision,
      draft: draftFor(current),
      conflict: false,
    });
  }
  function keepMine(draft: RecordDraft) {
    pendingEditor.current = null;
    if (!editor) return;
    setEditor({
      ...editor,
      draft,
      id: current?.id ?? crypto.randomUUID(),
      baseRevision: current?.revision ?? null,
      baseGenerationId: view.generationId,
      baseKeyRevision: view.keyRevision,
      conflict: false,
    });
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
    const current = view.objectRevisions.find(
      (object) => object.kind === "folder" && object.id === folder.id,
    );
    if (!current) return;
    app.setNotice("");
    setFolderName(folder.name);
    setFolderColor(folder.color ?? "default");
    setFolderEditor({
      kind: "rename-folder",
      id: current.id,
      name: folder.name,
      color: folder.color,
      baseRevision: current.revision,
      baseGenerationId: view.generationId,
    });
  }
  function deleteFolder(folder: VaultFolder) {
    setConfirmation({
      kind: "folder",
      id: folder.id,
      name: folder.name,
      revision: view.vaultRevision,
    });
  }
  function saveFolder() {
    if (!folderEditor) return;
    const creating = folderEditor.kind === "create";
    void mutate(
      {
        kind: "apply",
        intent: creating
          ? { kind: "create-folder", name: folderName, color: folderColor }
          : { ...folderEditor, name: folderName, color: folderColor },
      },
      creating ? "文件夹已创建。" : "文件夹已更新。",
      closeFolderEditor,
    );
  }
  function trashRecord(record: VaultRecord) {
    void mutate(
      {
        kind: "apply",
        intent: {
          kind: "trash",
          id: objectIdSchema.parse(record.id),
          baseRevision: record.revision,
        },
      },
      "账号已移入回收站。",
      () => setSelectedId(null),
    );
  }
  const activeCount = view.data.records.filter(
    (record) => record.deletedAt === null,
  ).length;
  return (
    <div className="vault-workspace">
      <aside className="vault-sidebar" aria-label="密码库分类">
        <nav aria-label="账号与文件夹">
          <div data-sidebar="group">
            <h2 data-sidebar="group-label">个人密码库</h2>
            <ul data-sidebar="menu" className="vault-scopes">
              {(
                [
                  {
                    id: "all",
                    label: "全部账号",
                    icon: Archive,
                    count: activeCount,
                  },
                  {
                    id: "favorites",
                    label: "收藏",
                    icon: Star,
                    count: view.data.records.filter(
                      (record) => record.deletedAt === null && record.favorite,
                    ).length,
                  },
                  {
                    id: "trash",
                    label: "回收站",
                    icon: Trash2,
                    count: view.data.records.length - activeCount,
                  },
                ] as const
              ).map(({ id, label, icon: Icon, count }) => (
                <li data-sidebar="menu-item" key={id}>
                  <button
                    data-sidebar="menu-button"
                    type="button"
                    disabled={app.busy || unknown}
                    aria-current={scope === id ? "page" : undefined}
                    onClick={() => chooseScope(id)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {label}
                    <span data-sidebar="menu-badge">{count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div data-sidebar="group">
            <div className="vault-folder-heading">
              <h3 data-sidebar="group-label">文件夹</h3>
              <button
                className="icon-button"
                type="button"
                aria-label="新增文件夹"
                disabled={app.busy || unknown || isOffline}
                onClick={createFolder}
              >
                <FolderPlus size={16} />
              </button>
            </div>
            <ul data-sidebar="menu" className="vault-scopes">
              {view.data.folders.map((item) => (
                <li
                  data-sidebar="menu-item"
                  className="vault-folder-row"
                  key={item.id}
                >
                  <button
                    type="button"
                    data-sidebar="menu-button"
                    aria-current={
                      scope === `folder:${item.id}` ? "page" : undefined
                    }
                    onClick={() => chooseScope(`folder:${item.id}`)}
                  >
                    <Folder
                      size={15}
                      color={
                        item.color ? folderColors[item.color].hex : undefined
                      }
                    />
                    <strong className="truncate font-medium">
                      {item.name}
                    </strong>
                  </button>
                  <FolderActions
                    name={item.name}
                    disabled={app.busy || unknown || isOffline}
                    onEdit={() => editFolder(item)}
                    onDelete={() => deleteFolder(item)}
                  />
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </aside>
      <section className="vault-main">
        <div className="vault-heading">
          <div>
            <h1>{title}</h1>
            {scope === "trash" && <p>删除的账号保留 30 天，到期后自动清理。</p>}
          </div>
          <div className="button-row">
            <VaultKeyChange
              app={app}
              method="master"
              disabled={
                unknown || editor !== null || folderName.length > 0 || isOffline
              }
            />
            <VaultBackupExport app={app} disabled={isOffline} />
            <VaultBrowserImport
              app={app}
              disabled={
                unknown || editor !== null || folderName.length > 0 || isOffline
              }
            />
            <VaultBackupRestore
              app={app}
              editing={editor !== null || folderName.length > 0}
              disabled={isOffline}
            />
            <button
              className="button secondary small"
              type="button"
              disabled={app.busy || unknown}
              aria-busy={app.refreshing}
              onClick={() =>
                void app
                  .perform({
                    kind: "refresh",
                    cleanup: editor === null,
                    accountEmail: email,
                  })
                  .then((reply) => {
                    if (reply?.kind === "result") {
                      if (reply.offline) {
                        app.setNotice("网络不可用，当前仍显示本机内容。");
                      } else {
                        app.setNotice("密码库已更新。");
                        onOnlineRecovered?.();
                      }
                    }
                  })
              }
            >
              <RefreshCw
                size={14}
                aria-hidden="true"
                className={
                  app.refreshing ? "motion-safe:animate-spin" : undefined
                }
              />
              {app.refreshing ? "正在同步…" : "刷新密码库"}
            </button>
            <button
              className="button primary small"
              type="button"
              disabled={app.busy || unknown || isOffline}
              onClick={() => openEditor()}
            >
              <Plus size={14} />
              新增账号
            </button>
          </div>
        </div>
        <div className={`vault-columns ${selected ? "has-selection" : ""}`}>
          <section className="vault-record-list" aria-label="账号列表">
            <label className="vault-search">
              <Search size={16} />
              <input
                ref={search}
                aria-label="搜索账号"
                type="search"
                placeholder="搜索名称、网址、用户名…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {records.length === 0 ? (
              <div className="empty-state">
                <h2>
                  {query
                    ? "没有找到账号"
                    : scope === "trash"
                      ? "回收站为空"
                      : "还没有账号"}
                </h2>
                <p>
                  {query
                    ? "试试其他名称、网址或用户名。"
                    : scope === "trash"
                      ? "删除的账号会在这里保留 30 天。"
                      : "新增第一条账号，开始整理你的密码库。"}
                </p>
                {!query && scope !== "trash" && (
                  <button
                    className="button secondary"
                    type="button"
                    disabled={isOffline}
                    onClick={() => openEditor()}
                  >
                    新增账号
                  </button>
                )}
              </div>
            ) : (
              <VaultRecordTable
                key={JSON.stringify([scope, query, tableReset])}
                records={records}
                folders={view.data.folders}
                busy={app.busy || unknown}
                writesBlocked={isOffline}
                selectedId={selectedId ?? undefined}
                onView={(record) => {
                  setSelectedId(record.id);
                  setRevealed(false);
                }}
                onEdit={openEditor}
                onTrash={trashRecord}
                onPurge={(record) => setConfirmation({ kind: "purge", record })}
                onCopy={(record, field) =>
                  void copy(
                    record[field],
                    field === "password" ? "密码" : "用户名",
                  )
                }
              />
            )}
          </section>
          {selected ? (
            <section
              className="record-detail vault-record-detail"
              aria-label="账号详情"
            >
              <button
                className="text-button vault-back"
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setRevealed(false);
                }}
              >
                <ArrowLeft size={15} />
                返回账号列表
              </button>
              <div className="detail-title">
                <span className="record-avatar large">
                  {selected.name.slice(0, 1)}
                </span>
                <div>
                  <h2>{selected.name}</h2>
                  <p className="detail-domain">
                    {selected.website || "未填写网址"}
                  </p>
                </div>
              </div>
              {selected.deletedAt === null ? (
                <div className="detail-toolbar">
                  <button
                    className="button secondary small"
                    type="button"
                    onClick={() => openEditor(selected)}
                    disabled={unknown || app.busy || isOffline}
                  >
                    编辑账号
                  </button>
                  <div className="button-row">
                    <button
                      className="icon-button"
                      type="button"
                      aria-label={selected.favorite ? "取消收藏" : "收藏账号"}
                      disabled={app.busy || unknown || isOffline}
                      onClick={() =>
                        void mutate(
                          {
                            kind: "apply",
                            intent: {
                              kind: "favorite",
                              id: objectIdSchema.parse(selected.id),
                              baseRevision: selected.revision,
                            },
                          },
                          selected.favorite ? "已取消收藏。" : "已收藏账号。",
                        )
                      }
                    >
                      <Star
                        size={18}
                        fill={selected.favorite ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="删除账号"
                      disabled={app.busy || unknown || isOffline}
                      onClick={() => trashRecord(selected)}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="vault-trash-actions">
                  <p>
                    剩余{" "}
                    {Math.max(
                      0,
                      Math.ceil(
                        (selected.deletedAt + RETENTION_MS - Date.now()) /
                          86400000,
                      ),
                    )}{" "}
                    天，到期后自动清理。
                  </p>
                  <div className="button-row">
                    <button
                      className="button secondary small"
                      type="button"
                      disabled={app.busy || unknown || isOffline}
                      onClick={() =>
                        void mutate(
                          {
                            kind: "apply",
                            intent: {
                              kind: "restore",
                              id: objectIdSchema.parse(selected.id),
                              baseRevision: selected.revision,
                            },
                          },
                          "账号已恢复。",
                          () => setSelectedId(null),
                        )
                      }
                    >
                      <Undo2 size={14} />
                      恢复账号
                    </button>
                    <button
                      className="button danger small"
                      type="button"
                      disabled={app.busy || unknown || isOffline}
                      onClick={() =>
                        setConfirmation({ kind: "purge", record: selected })
                      }
                    >
                      永久删除
                    </button>
                  </div>
                </div>
              )}
              <dl className="detail-fields">
                <div>
                  <dt>用户名或邮箱</dt>
                  <dd>
                    <span>{selected.username || "未填写"}</span>
                    <button
                      className="icon-button"
                      aria-label="复制用户名"
                      type="button"
                      disabled={!selected.username}
                      onClick={() => void copy(selected.username, "用户名")}
                    >
                      <Copy size={16} />
                    </button>
                  </dd>
                </div>
                <div>
                  <dt>密码</dt>
                  <dd>
                    <span
                      className={
                        revealed ? "vault-password-visible" : "password-mask"
                      }
                    >
                      {revealed ? selected.password : "••••••••••••"}
                    </span>
                    <div className="button-row">
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setRevealed(!revealed)}
                      >
                        {revealed ? "隐藏密码" : "显示密码"}
                      </button>
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="复制密码"
                        onClick={() => void copy(selected.password, "密码")}
                      >
                        <Copy size={16} />
                      </button>
                    </div>
                  </dd>
                </div>
                <div>
                  <dt>网址</dt>
                  <dd>{selected.website || "未填写"}</dd>
                </div>
                <div>
                  <dt>文件夹</dt>
                  <dd>
                    {view.data.folders.find(
                      (item) => item.id === selected.folderId,
                    )?.name ?? "未分类"}
                  </dd>
                </div>
                <div>
                  <dt>备注</dt>
                  <dd className="vault-notes">{selected.notes || "未填写"}</dd>
                </div>
              </dl>
              <p className="detail-footer">版本 {selected.revision}</p>
            </section>
          ) : null}
        </div>
      </section>
      <Drawer
        open={editor !== null}
        swipeDirection={editorDrawerDirection}
        showSwipeHandle={editorDrawerDirection === "down"}
        onOpenChange={(open) => {
          if (!open) requestCloseEditor();
        }}
      >
        <DrawerContent className="vault-drawer editor-drawer">
          {editor && (
            <VaultRecordEditor
              key={editor.id}
              editor={{ ...editor, conflict }}
              current={current}
              folders={view.data.folders}
              busy={app.busy || unknown}
              save={(draft) => void save(draft)}
              useRemote={acceptRemote}
              keepMine={keepMine}
              onDirtyChange={setEditorDirty}
            />
          )}
          {confirmation?.kind === "discard" && (
            <ConfirmDialog
              title="放弃未保存的修改？"
              confirm="放弃修改"
              onClose={() => setConfirmation(null)}
              onConfirm={() => {
                const next = confirmation.proceed;
                setConfirmation(null);
                next();
              }}
            >
              <p>未保存的内容会被清除，已保存的账号不受影响。</p>
            </ConfirmDialog>
          )}
          {unknown && editor && <VaultUncertainActions app={app} />}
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
        saveBlocked={unknown}
        feedback={
          unknown ? (
            <VaultUncertainActions app={app} />
          ) : (
            app.notice && (
              <p role="status" className="mt-4 text-sm">
                {app.notice}
              </p>
            )
          )
        }
        onChange={setFolderName}
        onClose={closeFolderEditor}
        onSave={saveFolder}
      />
      {confirmation?.kind === "purge" && (
        <ConfirmDialog
          title="永久删除账号？"
          confirm="永久删除"
          busy={app.busy}
          onClose={() => setConfirmation(null)}
          onConfirm={() =>
            void mutate(
              {
                kind: "apply",
                intent: {
                  kind: "purge",
                  id: objectIdSchema.parse(confirmation.record.id),
                  baseRevision: confirmation.record.revision,
                },
              },
              "账号已永久删除。",
              () => {
                setConfirmation(null);
                setSelectedId(null);
              },
            )
          }
        >
          <p>
            “{confirmation.record.name}”将从当前密码库删除，无法从回收站恢复。
          </p>
        </ConfirmDialog>
      )}
      {confirmation?.kind === "folder" && (
        <ConfirmDialog
          title="删除文件夹？"
          confirm="删除文件夹"
          busy={app.busy}
          onClose={() => setConfirmation(null)}
          onConfirm={() =>
            void mutate(
              {
                kind: "apply",
                intent: {
                  kind: "delete-folder",
                  id: objectIdSchema.parse(confirmation.id),
                  baseVaultRevision: confirmation.revision,
                },
              },
              "文件夹已删除，关联账号已转为未分类。",
              () => {
                setConfirmation(null);
                setScope("all");
              },
            )
          }
        >
          <p>
            删除“{confirmation.name}
            ”不会删除账号，其中的账号会同时转为未分类。若其他设备已修改内容，本次操作会停止。
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
