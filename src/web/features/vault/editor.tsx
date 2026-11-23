import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, Eye, EyeOff, KeyRound, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  type OpenVaultView,
  recordDraftSchema,
} from "../../../contracts/vault-worker";
import {
  type CharacterCategory,
  generatePassword,
} from "../../../core/domain/password";
import type {
  RecordDraft,
  VaultData,
  VaultRecord,
} from "../../../core/domain/vault";
import { Button } from "../../ui/button";
import { Field, FieldGroup, FieldLabel } from "../../ui/field";
import { Input } from "../../ui/input";

import { EditorFooter, EditorHeader, EditorSection } from "../editor-layout";

export type EditorState = {
  id: string;
  baseRevision: number | null;
  baseGenerationId: OpenVaultView["generationId"];
  baseKeyRevision: number;
  draft: RecordDraft;
  conflict: boolean;
};
export function VaultRecordEditor({
  editor,
  folders,
  current,
  busy,
  save,
  useRemote,
  keepMine,
  onDirtyChange,
}: {
  editor: EditorState;
  folders: VaultData["folders"];
  current: VaultRecord | undefined;
  busy: boolean;
  save: (draft: RecordDraft) => void;
  useRemote: () => void;
  keepMine: (draft: RecordDraft) => void;
  /** 把表单“是否有未保存修改”上报给外层，供关闭 Drawer 前的确认使用。 */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const characterOptions: { category: CharacterCategory; label: string }[] = [
    { category: "lower", label: "小写字母" },
    { category: "upper", label: "大写字母" },
    { category: "digits", label: "数字" },
    { category: "symbols", label: "符号" },
  ];
  const [visible, setVisible] = useState(false);
  const [length, setLength] = useState(20);
  const [categories, setCategories] = useState<CharacterCategory[]>([
    "lower",
    "upper",
    "digits",
    "symbols",
  ]);
  const {
    register,
    reset,
    setValue,
    control,
    getValues,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<RecordDraft>({
    defaultValues: editor.draft,
    resolver: zodResolver(recordDraftSchema),
  });
  useEffect(() => reset(editor.draft), [editor.draft, reset]);
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);
  const folderId = useWatch({ control, name: "folderId" });
  const invalidFolder =
    folderId !== null && !folders.some((folder) => folder.id === folderId);
  return (
    <>
      <EditorHeader
        title={editor.baseRevision === null ? "新增账号" : "编辑账号"}
        description={"保存登录凭据，并按文件夹管理账号。"}
      />
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={handleSubmit((draft) => {
          if (!invalidFolder && !editor.conflict) save(draft);
        })}
      >
        <div className="drawer-scroll-area min-h-0 flex-1 overflow-y-auto">
          {editor.conflict && (
            <section className="vault-conflict" aria-label="修改冲突">
              <h2>当前版本已有变化</h2>
              <p>你的修改仍保留在表单中，请核对当前版本后选择。</p>
              {current ? (
                <dl>
                  <dt>当前名称</dt>
                  <dd>{current.name}</dd>
                  <dt>当前用户名</dt>
                  <dd>{current.username || "未填写"}</dd>
                  <dt>当前密码</dt>
                  <dd>••••••••</dd>
                  <dt>当前网址</dt>
                  <dd>{current.website || "未填写"}</dd>
                  <dt>当前备注</dt>
                  <dd>{current.notes || "未填写"}</dd>
                </dl>
              ) : (
                <p>
                  这条记录已不在可编辑账号中。可以放弃草稿，或另建一条账号。
                </p>
              )}
              <div className="button-row">
                <button
                  className="button secondary"
                  type="button"
                  onClick={useRemote}
                  disabled={busy}
                >
                  使用服务器版本
                </button>
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => keepMine(getValues())}
                  disabled={busy}
                >
                  {current ? "保留我的修改" : "将草稿另建为新账号"}
                </button>
              </div>
              <p className="field-help">保留修改后仍需再次点击保存。</p>
            </section>
          )}
          <fieldset disabled={busy} className="editor-fields">
            <EditorSection title="登录信息">
              <FieldGroup>
                <Field data-invalid={Boolean(errors.name)}>
                  <FieldLabel htmlFor="editor-name">名称</FieldLabel>
                  <Input
                    id="editor-name"
                    aria-invalid={Boolean(errors.name)}
                    aria-label="名称"
                    {...register("name")}
                    maxLength={200}
                    required
                  />
                </Field>
                <Field data-invalid={Boolean(errors.username)}>
                  <FieldLabel htmlFor="editor-username">
                    用户名或邮箱
                  </FieldLabel>
                  <Input
                    id="editor-username"
                    aria-invalid={Boolean(errors.username)}
                    aria-label="用户名或邮箱"
                    autoComplete="off"
                    {...register("username")}
                    maxLength={500}
                  />
                </Field>
                <Field data-invalid={Boolean(errors.password)}>
                  <FieldLabel htmlFor="editor-password">密码</FieldLabel>
                  <div className="editor-password">
                    <Input
                      id="editor-password"
                      aria-invalid={Boolean(errors.password)}
                      aria-label="账号密码"
                      type={visible ? "text" : "password"}
                      autoComplete="new-password"
                      {...register("password")}
                      maxLength={2000}
                      required
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="absolute end-1 top-0.5"
                      aria-label={visible ? "隐藏账号密码" : "显示账号密码"}
                      aria-pressed={visible}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? (
                        <EyeOff aria-hidden="true" />
                      ) : (
                        <Eye aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </Field>
                <details className="vault-generator">
                  <summary>
                    <KeyRound size={15} aria-hidden="true" />
                    生成随机密码
                    <ChevronDown size={15} aria-hidden="true" />
                  </summary>
                  <div className="vault-generator-options">
                    <label>
                      密码长度
                      <input
                        aria-label="密码长度"
                        type="number"
                        min={8}
                        max={64}
                        value={length}
                        onChange={(event) =>
                          setLength(Number(event.target.value))
                        }
                      />
                    </label>
                    {characterOptions.map(({ category, label }) => (
                      <label className="vault-check" key={category}>
                        <input
                          type="checkbox"
                          checked={categories.includes(category)}
                          onChange={(event) =>
                            setCategories(
                              event.target.checked
                                ? [...categories, category]
                                : categories.filter(
                                    (value) => value !== category,
                                  ),
                            )
                          }
                        />
                        {label}
                      </label>
                    ))}
                    <button
                      className="button secondary"
                      type="button"
                      disabled={
                        categories.length === 0 ||
                        length < 8 ||
                        length > 64 ||
                        !Number.isInteger(length)
                      }
                      onClick={() =>
                        setValue(
                          "password",
                          generatePassword(length, categories),
                          {
                            shouldDirty: true,
                            shouldValidate: true,
                          },
                        )
                      }
                    >
                      <RefreshCw size={14} />
                      生成密码
                    </button>
                  </div>
                </details>
              </FieldGroup>
            </EditorSection>
            <EditorSection title="账号详情">
              <FieldGroup>
                <Field data-invalid={Boolean(errors.website)}>
                  <FieldLabel htmlFor="editor-website">网址</FieldLabel>
                  <Input
                    id="editor-website"
                    aria-invalid={Boolean(errors.website)}
                    aria-label="网址"
                    {...register("website")}
                    maxLength={2000}
                    placeholder="https://example.com"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="editor-folder">文件夹</FieldLabel>
                  <select
                    id="editor-folder"
                    aria-label="文件夹"
                    value={folderId ?? ""}
                    onChange={(event) =>
                      setValue("folderId", event.target.value || null, {
                        shouldDirty: true,
                      })
                    }
                  >
                    <option value="">未分类</option>
                    {invalidFolder && (
                      <option value={folderId ?? ""}>
                        原文件夹已删除，请重新选择
                      </option>
                    )}
                    {folders.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {invalidFolder && (
                  <p className="form-error">
                    原文件夹已删除，请选择其他文件夹或未分类。
                  </p>
                )}
                <Field data-invalid={Boolean(errors.notes)}>
                  <FieldLabel htmlFor="editor-notes">备注</FieldLabel>
                  <textarea
                    id="editor-notes"
                    aria-invalid={Boolean(errors.notes)}
                    aria-label="备注"
                    rows={5}
                    {...register("notes")}
                    maxLength={10000}
                  />
                </Field>
                <label className="editor-favorite">
                  <input type="checkbox" {...register("favorite")} />
                  收藏账号
                </label>

                {Object.keys(errors).length > 0 && (
                  <p role="alert" className="form-error">
                    请检查名称、密码和其他字段后重试。
                  </p>
                )}
              </FieldGroup>
            </EditorSection>
          </fieldset>
        </div>
        <EditorFooter
          busy={busy}
          disabled={editor.conflict || invalidFolder}
          cancelLabel="取消编辑"
          label="保存账号"
          status={isDirty ? "有未保存的修改" : undefined}
        />
      </form>
    </>
  );
}
