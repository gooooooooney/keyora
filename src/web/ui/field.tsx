import type { ComponentProps } from "react";
import { cn } from "./cn";

export function FieldGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="field-group"
      className={cn("group/field-group flex w-full flex-col gap-5", className)}
      {...props}
    />
  );
}

export function Field({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="field"
      className={cn(
        "group/field flex w-full flex-col gap-2 data-[invalid=true]:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

export function FieldLabel({ className, ...props }: ComponentProps<"label">) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: Callers associate the label with an input using htmlFor.
    <label
      data-slot="field-label"
      className={cn(
        "w-fit text-sm leading-snug font-medium select-none group-data-[disabled=true]/field:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
