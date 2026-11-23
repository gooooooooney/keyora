import { ChevronDown, Eye, EyeOff, KeyRound, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DemoConflict } from "../../adapters/demo/service";
import {
  type CharacterCategory,
  characterSets,
  generatePassword,
} from "../../core/domain/password";
import type { RecordDraft, VaultRecord } from "../../core/domain/vault";
import type { DemoController } from "../session/use-demo-session";
import { Button } from "../ui/button";
import { Field, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

import { EditorFooter, EditorHeader, EditorSection } from "./editor-layout";

export function RecordEditor({
  app,
  record,
  onDone,
  onDirtyChange,
}: {
  app: DemoController;
  record: VaultRecord | undefined;
  onDone: (id?: string) => void;
  /** 把表单“是否有未保存修改”上报给外层，供关闭 Drawer 前的确认使用。 */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [id] = useState(() => record?.id ?? crypto.randomUUID());
  const [initial] = useState<RecordDraft>(() =>
    record
      ? {
          name: record.name,
          username: record.username,
          password: record.password,
          website: record.website,
          notes: record.notes,
          folderId: record.folderId,
          favorite: record.favorite,
        }
      : {
          name: "",
          username: "",
          password: "",
          website: "",
          notes: "",
          folderId: null,
          favorite: false,
        },
  );
  const [draft, setDraft] = useState(initial);
  const [showPassword, setShowPassword] = useState(false);
  const [length, setLength] = useState(20);
  const [categories, setCategories] = useState<CharacterCategory[]>([
    "lower",
    "upper",
    "digits",
    "symbols",
  ]);
  const [conflict, setConflict] = useState<VaultRecord | null>(null);
  const [error, setError] = useState("");
  const allowNavigation = useRef(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (dirty && !allowNavigation.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [dirty]);
  const data = app.phase.kind === "unlocked" ? app.phase.data : null;
  if (!data) return null;
  function change<K extends keyof RecordDraft>(key: K, value: RecordDraft[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }
  async function save(expected: number | null) {
    setError("");
    await app.run(
      (current) =>
        app.service.save(
          draft,
          id,
          expected,
          conflict ? "normal" : app.scenario,
          current,
        ),
      (result) => {
        app.updateData(result);
        app.setNotice("已保存。");
        allowNavigation.current = true;
        onDone(id);
      },
      (problem) => {
        if (problem instanceof DemoConflict) {
          setConflict(problem.current);
          app.setScenario("normal");
        } else setError(problem.message);
      },
    );
  }
  const labels: Record<CharacterCategory, string> = {
    lower: "小写字母",
    upper: "大写字母",
    digits: "数字",
    symbols: "符号",
  };
  return (
    <>
      <EditorHeader
        title={!record ? "新增账号" : "编辑账号"}
        description={"仅在演示中保存。请使用虚构的账号和密码。"}
      />
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void save(record?.revision ?? null);
        }}
      >
        <div className="drawer-scroll-area min-h-0 flex-1 overflow-y-auto">
          <fieldset disabled={app.busy} className="editor-fields">
            <EditorSection title="登录信息">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="editor-name">
                    <span>
                      名称 <span aria-hidden="true">*</span>
                    </span>
                  </FieldLabel>
                  <Input
                    id="editor-name"
                    value={draft.name}
                    maxLength={200}
                    required
                    onChange={(event) => change("name", event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="editor-username">
                    用户名或邮箱
                  </FieldLabel>
                  <Input
                    id="editor-username"
                    value={draft.username}
                    maxLength={500}
                    autoComplete="off"
                    onChange={(event) => change("username", event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="editor-password">
                    <span>
                      密码 <span aria-hidden="true">*</span>
                    </span>
                  </FieldLabel>
                  <span className="editor-password">
                    <Input
                      id="editor-password"
                      type={showPassword ? "text" : "password"}
                      value={draft.password}
                      maxLength={2000}
                      autoComplete="new-password"
                      required
                      onChange={(event) =>
                        change("password", event.target.value)
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="absolute end-1 top-0.5"
                      aria-label={
                        showPassword ? "隐藏账号密码" : "显示账号密码"
                      }
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? (
                        <EyeOff aria-hidden="true" />
                      ) : (
                        <Eye aria-hidden="true" />
                      )}
                    </Button>
                  </span>
                </Field>
                <details className="generator">
                  <summary>
                    <KeyRound size={15} aria-hidden="true" />
                    生成随机密码
                    <ChevronDown size={15} aria-hidden="true" />
                  </summary>
                  <div className="generator-body">
                    <label className="field">
                      密码长度{" "}
                      <span className="generator-length">{length}</span>
                      <input
                        type="range"
                        min={8}
                        max={64}
                        value={length}
                        onChange={(event) =>
                          setLength(Number(event.target.value))
                        }
                      />
                    </label>
                    <div className="generator-options">
                      {Object.entries(characterSets).map(([category]) => {
                        const key = categoriesFrom(category);
                        return (
                          <label className="check-field" key={key}>
                            <input
                              type="checkbox"
                              checked={categories.includes(key)}
                              onChange={(event) =>
                                setCategories(
                                  event.target.checked
                                    ? [...categories, key]
                                    : categories.filter((item) => item !== key),
                                )
                              }
                            />
                            {labels[key]}
                          </label>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        try {
                          change(
                            "password",
                            generatePassword(length, categories),
                          );
                          setError("");
                        } catch (problem) {
                          setError(
                            problem instanceof Error
                              ? problem.message
                              : "密码生成失败。",
                          );
                        }
                      }}
                    >
                      <RefreshCw size={14} />
                      生成并填入
                    </button>
                  </div>
                </details>
              </FieldGroup>
            </EditorSection>
            <EditorSection title="账号详情">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="editor-website">网址</FieldLabel>
                  <Input
                    id="editor-website"
                    value={draft.website}
                    maxLength={2000}
                    placeholder="https://example.com"
                    onChange={(event) => change("website", event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="editor-folder">文件夹</FieldLabel>
                  <select
                    id="editor-folder"
                    value={draft.folderId ?? ""}
                    onChange={(event) =>
                      change("folderId", event.target.value || null)
                    }
                  >
                    <option value="">未分类</option>
                    {data.folders.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="record-notes">备注</FieldLabel>
                  <textarea
                    id="record-notes"
                    rows={4}
                    value={draft.notes}
                    maxLength={10000}
                    onChange={(event) => change("notes", event.target.value)}
                  />
                </Field>
                <label className="editor-favorite">
                  <input
                    type="checkbox"
                    checked={draft.favorite}
                    onChange={(event) =>
                      change("favorite", event.target.checked)
                    }
                  />
                  加入收藏
                </label>
              </FieldGroup>
            </EditorSection>
          </fieldset>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          {conflict ? (
            <section className="conflict-panel" aria-label="版本冲突">
              <h2>此账号在另一设备上有新修改</h2>
              <p>核对后选择一个版本。不会自动合并或覆盖。</p>
              <div className="compare-grid">
                <div>
                  <h3>当前版本</h3>
                  <p>{conflict.name}</p>
                  <p>{conflict.username || "无用户名"}</p>
                  <p>{conflict.website || "无网址"}</p>
                  <p>
                    文件夹{" "}
                    {data.folders.find(
                      (folder) => folder.id === conflict.folderId,
                    )?.name ?? "未分类"}
                  </p>
                  <p>{conflict.favorite ? "已收藏" : "未收藏"}</p>
                  <p>{conflict.notes || "无备注"}</p>
                </div>
                <div>
                  <h3>我的修改</h3>
                  <p>{draft.name}</p>
                  <p>{draft.username || "无用户名"}</p>
                  <p>{draft.website || "无网址"}</p>
                  <p>
                    文件夹{" "}
                    {data.folders.find((folder) => folder.id === draft.folderId)
                      ?.name ?? "未分类"}
                  </p>
                  <p>{draft.favorite ? "已收藏" : "未收藏"}</p>
                  <p>{draft.notes || "无备注"}</p>
                </div>
              </div>
              <details>
                <summary>查看两个版本的密码</summary>
                <p>
                  当前版本 <code>{conflict.password}</code>
                </p>
                <p>
                  我的修改 <code>{draft.password}</code>
                </p>
              </details>
              <div className="button-row">
                <button
                  type="button"
                  className="button secondary"
                  disabled={app.busy}
                  onClick={() => {
                    app.updateData(app.service.snapshot());
                    allowNavigation.current = true;
                    onDone(id);
                    app.setNotice("已使用当前版本。");
                  }}
                >
                  使用当前版本
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={app.busy}
                  onClick={() => void save(conflict.revision)}
                >
                  保留我的修改
                </button>
              </div>
            </section>
          ) : null}
        </div>
        <EditorFooter
          busy={app.busy}
          label="保存账号"
          status={dirty ? "有未保存的修改" : undefined}
        />
      </form>
    </>
  );
}

function categoriesFrom(value: string): CharacterCategory {
  switch (value) {
    case "lower":
    case "upper":
    case "digits":
    case "symbols":
      return value;
    default:
      throw new Error("Unknown character category.");
  }
}
