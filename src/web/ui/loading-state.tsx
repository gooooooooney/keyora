import { Skeleton } from "./skeleton";

export function LoadingState({ label }: { label: string }) {
  return (
    <div
      className="grid min-h-[50svh] w-full place-items-center px-4"
      role="status"
    >
      <span className="sr-only">{label}</span>
      <div
        className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-solid border-border bg-card p-6"
        aria-hidden="true"
      >
        <Skeleton className="size-8" />
        <Skeleton className="h-5 w-40 max-w-full" />
        <Skeleton className="h-3 w-56 max-w-full" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    </div>
  );
}
