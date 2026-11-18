import {
  ArrowLeft,
  Copy,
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
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import {
  type OpenVaultView,
  recordDraftSchema,
} from "../../../contracts/vault-worker";
import { objectIdSchema } from "../../../core/crypto/protocol";
import {
  RETENTION_MS,
  type RecordDraft,
  selectRecords,
  type VaultRecord,
  type VaultScope,
} from "../../../core/domain/vault";
import {
  useVaultSession,
  type VaultController,
} from "../../session/use-vault-session";
import { ConfirmDialog } from "../shared";
import { VaultBackupExport } from "./backup-export";
import { VaultBackupRestore } from "./backup-restore";
import { type EditorState, VaultRecordEditor } from "./editor";
import { VaultEntry } from "./entry";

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

export function VaultSurface({ email }: { email: string }) {
  const app = useVaultSession(email);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname && app.hasUnsaved(),
  );
  const unknown =
    (app.view.kind === "open" || app.view.kind === "recovery") &&
    app.view.write === "unknown";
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
              <option value={1}>1 分钟</option>
              <option value={5}>5 分钟</option>
              <option value={15}>15 分钟</option>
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
      {app.notice && (
        <div className="notice" role="status">
          <span>{app.notice}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭密码库提示"
            onClick={() => app.setNotice("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {unknown && (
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
                  .perform(
                    { kind: "reconcile", retry: false },
                    "保存结果已确认。",
                  )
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
                  .perform(
                    { kind: "reconcile", retry: true },
                    "保存结果已确认。",
                  )
                  .then((reply) => {
                    if (reply?.kind === "result") app.signalUpdate();
                  })
              }
            >
              重试原请求
            </button>
          </div>
        </section>
      )}
      {app.view.kind === "open" ? (
        <VaultWorkspace key={app.epoch} app={app} view={app.view} />
      ) : (
        <VaultEntry key={`${app.epoch}:${app.view.kind}`} app={app} />
      )}
      {blocker.state === "blocked" && (
        <ConfirmDialog
          title="离开密码库？"
          confirm="放弃并离开"
          onClose={() => blocker.reset()}
          onConfirm={() => {
            app.lock();
            blocker.proceed();
          }}
        >
          <p>
            离开会锁定密码库并清除未保存的内容。已提交的保存可能仍会完成，再次解锁后可核对。
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function VaultWorkspace({
  app,
  view,
}: {
  app: VaultController;
  view: OpenVaultView;
}) {
  const [scope, setScope] = useState<VaultScope>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [newFolder, setNewFolder] = useState(false);
  const [folderName, setFolderName] = useState("");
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
        pendingEditor.current = null;
        setEditor(null);
        setSelectedId(saved.id);
        setScope("all");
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
  async function save() {
    if (!editor || conflict || unknown) return;
    const validDraft = recordDraftSchema.safeParse(editor.draft);
    if (!validDraft.success) {
      app.setNotice("请检查名称、密码和文件夹后重试。");
      return;
    }
    const submitted = { ...editor, draft: validDraft.data };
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
      closeEditor();
      setSelectedId(submitted.id);
      setScope("all");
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
  function keepMine() {
    pendingEditor.current = null;
    if (!editor) return;
    setEditor({
      ...editor,
      id: current?.id ?? crypto.randomUUID(),
      baseRevision: current?.revision ?? null,
      baseGenerationId: view.generationId,
      baseKeyRevision: view.keyRevision,
      conflict: false,
    });
  }
  const activeCount = view.data.records.filter(
    (record) => record.deletedAt === null,
  ).length;
  return (
    <div className="vault-workspace">
      <aside className="vault-sidebar" aria-label="密码库分类">
        <h2>个人密码库</h2>
        <div className="vault-scopes">
          <button
            type="button"
            disabled={app.busy || unknown}
            aria-current={scope === "all" ? "page" : undefined}
            onClick={() => chooseScope("all")}
          >
            全部账号<span>{activeCount}</span>
          </button>
          <button
            type="button"
            disabled={app.busy || unknown}
            aria-current={scope === "favorites" ? "page" : undefined}
            onClick={() => chooseScope("favorites")}
          >
            <Star size={15} />
            收藏
            <span>
              {
                view.data.records.filter(
                  (record) => record.deletedAt === null && record.favorite,
                ).length
              }
            </span>
          </button>
          <button
            type="button"
            disabled={app.busy || unknown}
            aria-current={scope === "trash" ? "page" : undefined}
            onClick={() => chooseScope("trash")}
          >
            <Trash2 size={15} />
            回收站<span>{view.data.records.length - activeCount}</span>
          </button>
        </div>
        <div className="vault-folder-heading">
          <h3>文件夹</h3>
          <button
            className="icon-button"
            type="button"
            aria-label="新增文件夹"
            disabled={app.busy || unknown}
            onClick={() => setNewFolder(!newFolder)}
          >
            <FolderPlus size={16} />
          </button>
        </div>
        {newFolder && (
          <form
            className="vault-folder-form"
            onSubmit={(event) => {
              event.preventDefault();
              void mutate(
                {
                  kind: "apply",
                  intent: { kind: "create-folder", name: folderName },
                },
                "文件夹已创建。",
                () => {
                  setNewFolder(false);
                  setFolderName("");
                },
              );
            }}
          >
            <label className="field">
              文件夹名称
              <input
                aria-label="文件夹名称"
                value={folderName}
                maxLength={80}
                required
                onChange={(event) => setFolderName(event.target.value)}
              />
            </label>
            <div className="button-row">
              <button
                className="button secondary small"
                type="button"
                onClick={() => {
                  setNewFolder(false);
                  setFolderName("");
                }}
              >
                取消新建文件夹
              </button>
              <button
                className="button primary small"
                type="submit"
                disabled={app.busy || unknown || !folderName.trim()}
              >
                创建文件夹
              </button>
            </div>
          </form>
        )}
        <div className="vault-scopes">
          {view.data.folders.map((item) => (
            <div className="vault-folder-row" key={item.id}>
              <button
                type="button"
                aria-current={
                  scope === `folder:${item.id}` ? "page" : undefined
                }
                onClick={() => chooseScope(`folder:${item.id}`)}
              >
                <Folder size={15} />
                {item.name}
              </button>
              <button
                className="icon-button"
                aria-label={`删除文件夹 ${item.name}`}
                type="button"
                disabled={app.busy || unknown}
                onClick={() =>
                  setConfirmation({
                    kind: "folder",
                    id: item.id,
                    name: item.name,
                    revision: view.vaultRevision,
                  })
                }
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      </aside>
      <section className="vault-main">
        <div className="vault-heading">
          <div>
            <h1>{title}</h1>
            <p>
              {scope === "trash"
                ? "删除的账号保留 30 天，到期后自动清理。"
                : "集中整理，随时取用。"}
            </p>
          </div>
          <div className="button-row">
            <VaultBackupExport app={app} />
            <VaultBackupRestore
              app={app}
              editing={editor !== null || folderName.length > 0}
            />
            <button
              className="button secondary small"
              type="button"
              disabled={app.busy || unknown}
              onClick={() =>
                void app.perform(
                  { kind: "refresh", cleanup: editor === null },
                  "密码库已更新。",
                )
              }
            >
              <RefreshCw size={14} />
              刷新密码库
            </button>
            <button
              className="button primary small"
              type="button"
              disabled={app.busy || unknown}
              onClick={() => openEditor()}
            >
              <Plus size={14} />
              新增账号
            </button>
          </div>
        </div>
        {editor ? (
          <VaultRecordEditor
            key={editor.id}
            editor={{ ...editor, conflict }}
            current={current}
            folders={view.data.folders}
            busy={app.busy || unknown}
            update={(draft) => {
              setEditor({ ...editor, draft });
            }}
            save={() => void save()}
            cancel={() =>
              guarded(() => {
                closeEditor();
              })
            }
            useRemote={acceptRemote}
            keepMine={keepMine}
          />
        ) : (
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
                      onClick={() => openEditor()}
                    >
                      新增账号
                    </button>
                  )}
                </div>
              ) : (
                <ul>
                  {records.map((record) => (
                    <li key={record.id}>
                      <button
                        type="button"
                        disabled={app.busy || unknown}
                        className={`record-link ${selectedId === record.id ? "selected" : ""}`}
                        onClick={() => {
                          setSelectedId(record.id);
                          setRevealed(false);
                        }}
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
                        {record.favorite && (
                          <Star size={13} fill="currentColor" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="list-footer">{records.length} 条记录</p>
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
                      disabled={unknown || app.busy}
                    >
                      编辑账号
                    </button>
                    <div className="button-row">
                      <button
                        className="icon-button"
                        type="button"
                        aria-label={selected.favorite ? "取消收藏" : "收藏账号"}
                        disabled={app.busy || unknown}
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
                        disabled={app.busy || unknown}
                        onClick={() =>
                          void mutate(
                            {
                              kind: "apply",
                              intent: {
                                kind: "trash",
                                id: objectIdSchema.parse(selected.id),
                                baseRevision: selected.revision,
                              },
                            },
                            "账号已移入回收站。",
                            () => setSelectedId(null),
                          )
                        }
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
                        disabled={app.busy || unknown}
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
                        disabled={app.busy || unknown}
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
                    <dd className="vault-notes">
                      {selected.notes || "未填写"}
                    </dd>
                  </div>
                </dl>
                <p className="detail-footer">版本 {selected.revision}</p>
              </section>
            ) : (
              <section className="detail-placeholder">
                <h2>选择一条账号</h2>
                <p>查看详情，或新增账号开始整理。</p>
              </section>
            )}
          </div>
        )}
      </section>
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
