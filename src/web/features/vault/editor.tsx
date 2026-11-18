import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, RefreshCw } from "lucide-react";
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
  cancel,
  useRemote,
  keepMine,
}: {
  editor: EditorState;
  folders: VaultData["folders"];
  current: VaultRecord | undefined;
  busy: boolean;
  save: (draft: RecordDraft) => void;
  cancel: () => void;
  useRemote: () => void;
  keepMine: (draft: RecordDraft) => void;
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
    formState: { errors },
  } = useForm<RecordDraft>({
    defaultValues: editor.draft,
    resolver: zodResolver(recordDraftSchema),
  });
  useEffect(() => reset(editor.draft), [editor.draft, reset]);
  const folderId = useWatch({ control, name: "folderId" });
  const invalidFolder =
    folderId !== null && !folders.some((folder) => folder.id === folderId);
  return (
    <section className="vault-editor" aria-labelledby="record-editor-title">
      <div className="page-heading">
        <h1 id="record-editor-title">
          {editor.baseRevision === null ? "新增账号" : "编辑账号"}
        </h1>
        <p>仅在收到保存确认后才会显示已保存。</p>
      </div>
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
            <p>这条记录已不在可编辑账号中。可以放弃草稿，或另建一条账号。</p>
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
      <form
        onSubmit={handleSubmit((draft) => {
          if (!invalidFolder && !editor.conflict) save(draft);
        })}
      >
        <fieldset disabled={busy}>
          <div className="form-grid">
            <label className="field">
              名称
              <input
                aria-label="名称"
                {...register("name")}
                maxLength={200}
                required
              />
            </label>
            <label className="field">
              用户名或邮箱
              <input
                aria-label="用户名或邮箱"
                autoComplete="off"
                {...register("username")}
                maxLength={500}
              />
            </label>
          </div>
          <label className="field">
            密码
            <div className="vault-password-input">
              <input
                aria-label="账号密码"
                type={visible ? "text" : "password"}
                autoComplete="new-password"
                {...register("password")}
                maxLength={2000}
                required
              />
              <button
                type="button"
                className="icon-button"
                aria-label={visible ? "隐藏账号密码" : "显示账号密码"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
          <details className="vault-generator">
            <summary>生成随机密码</summary>
            <div className="vault-generator-options">
              <label>
                密码长度
                <input
                  aria-label="密码长度"
                  type="number"
                  min={8}
                  max={64}
                  value={length}
                  onChange={(event) => setLength(Number(event.target.value))}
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
                          : categories.filter((value) => value !== category),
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
                  setValue("password", generatePassword(length, categories), {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              >
                <RefreshCw size={14} />
                生成密码
              </button>
            </div>
          </details>
          <label className="field">
            网址
            <input
              aria-label="网址"
              {...register("website")}
              maxLength={2000}
              placeholder="https://example.com"
            />
          </label>
          <div className="form-grid">
            <label className="field">
              文件夹
              <select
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
            </label>
            <label className="vault-check">
              <input type="checkbox" {...register("favorite")} />
              收藏账号
            </label>
          </div>
          {invalidFolder && (
            <p className="form-error">
              原文件夹已删除，请选择其他文件夹或未分类。
            </p>
          )}
          <label className="field">
            备注
            <textarea
              aria-label="备注"
              rows={5}
              {...register("notes")}
              maxLength={10000}
            />
          </label>
          {Object.keys(errors).length > 0 && (
            <p role="alert" className="form-error">
              请检查名称、密码和其他字段后重试。
            </p>
          )}
          <div className="form-footer">
            <p>未保存的内容仅保留在当前解锁会话中，锁定会清除。</p>
            <div className="button-row">
              <button
                type="button"
                className="button secondary"
                onClick={cancel}
              >
                取消编辑
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={busy || editor.conflict || invalidFolder}
              >
                {busy ? "正在保存…" : "保存账号"}
              </button>
            </div>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
