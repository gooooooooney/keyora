import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../ui/button";
import { Drawer, DrawerContent } from "../ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

import { EditorFooter, EditorHeader } from "./editor-layout";

export function FolderActions({
  name,
  disabled,
  onEdit,
  onDelete,
}: {
  name: string;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={`${name} 的文件夹操作`}
        disabled={disabled}
      >
        <MoreHorizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onEdit}>
            <Pencil aria-hidden="true" />
            编辑文件夹
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <Trash2 aria-hidden="true" />
            删除文件夹
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FolderEditor({
  mode,
  direction,
  name,
  originalName,
  busy,
  saveBlocked,
  feedback,
  onChange,
  onClose,
  onSave,
}: {
  mode: "create" | "rename" | null;
  direction: "right" | "down";
  name: string;
  originalName?: string;
  busy: boolean;
  saveBlocked?: boolean;
  feedback?: ReactNode;
  onChange: (name: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const creating = mode === "create";
  const canSave = Boolean(
    mode &&
      name.trim() &&
      name.trim() !== originalName &&
      !busy &&
      !saveBlocked,
  );
  return (
    <Drawer
      open={mode !== null}
      swipeDirection={direction}
      showSwipeHandle={direction === "down"}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DrawerContent className="vault-drawer editor-drawer">
        <EditorHeader
          title={creating ? "新建文件夹" : "编辑文件夹"}
          description={
            creating
              ? "用文件夹整理相关账号。"
              : "改名后，原有账号仍归在此文件夹。"
          }
          closeDisabled={busy}
        />
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) onSave();
          }}
        >
          <div className="drawer-scroll-area min-h-0 flex-1 overflow-y-auto">
            <FieldGroup>
              <Field data-disabled={busy}>
                <FieldLabel htmlFor="folder-editor-name">文件夹名称</FieldLabel>
                <Input
                  id="folder-editor-name"
                  placeholder="例如：工作"
                  autoComplete="off"
                  value={name}
                  maxLength={80}
                  required
                  disabled={busy}
                  onChange={(event) => onChange(event.target.value)}
                />
              </Field>
            </FieldGroup>

            {feedback}
          </div>
          <EditorFooter
            busy={busy}
            disabled={!canSave}
            closeDisabled={busy}
            label={creating ? "创建文件夹" : "保存修改"}
          />
        </form>
      </DrawerContent>
    </Drawer>
  );
}
