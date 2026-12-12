import { CircleAlert, CircleCheck, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../ui/button";
import { cn } from "../../ui/cn";

export function Feedback({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  const Icon = error ? CircleAlert : CircleCheck;
  return (
    <div
      role={error ? "alert" : "status"}
      className={cn(
        "flex min-w-0 items-start gap-2 rounded-lg border px-3 py-2 text-sm wrap-anywhere",
        error
          ? "border-red-500/25 bg-red-500/5 text-red-800 dark:text-red-300"
          : "border-border bg-muted/40 text-foreground",
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4",
          !error && "text-emerald-700 dark:text-emerald-400",
        )}
        aria-hidden="true"
      />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function RefreshButton({
  label = "刷新",
  busy,
  onClick,
}: {
  label?: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={onClick}
    >
      <RefreshCw
        className={cn("size-3.5", busy && "motion-safe:animate-spin")}
        aria-hidden="true"
      />
      {label}
    </Button>
  );
}
