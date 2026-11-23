import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../ui/button";
import {
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "../ui/drawer";
import { Skeleton } from "../ui/skeleton";

export function EditorHeader({
  title,
  description,
  closeDisabled,
}: {
  title: string;
  description: string;
  closeDisabled?: boolean;
}) {
  return (
    <DrawerHeader>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <DrawerTitle>{title}</DrawerTitle>
        <DrawerDescription>{description}</DrawerDescription>
      </div>
      <DrawerClose
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label="关闭编辑面板"
        disabled={closeDisabled}
      >
        <X aria-hidden="true" />
      </DrawerClose>
    </DrawerHeader>
  );
}

export function EditorSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="editor-section">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function EditorFooter({
  busy,
  disabled,
  closeDisabled,
  label,
  cancelLabel = "取消",
  status,
}: {
  busy: boolean;
  disabled?: boolean;
  closeDisabled?: boolean;
  label: string;
  cancelLabel?: string;
  status?: string;
}) {
  return (
    <DrawerFooter>
      {status && <p className="text-xs text-muted-foreground">{status}</p>}
      <div className="button-row ml-auto">
        <DrawerClose
          render={<Button variant="outline" disabled={closeDisabled} />}
        >
          {cancelLabel}
        </DrawerClose>
        <Button type="submit" disabled={busy || disabled}>
          {busy && (
            <Skeleton className="size-4 bg-current/25" aria-hidden="true" />
          )}
          {busy ? "正在保存…" : label}
        </Button>
      </div>
    </DrawerFooter>
  );
}
