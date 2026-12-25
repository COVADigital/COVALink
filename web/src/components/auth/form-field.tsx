import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface FormFieldProps extends ComponentProps<typeof Input> {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  /** Account settings: a filled box with the label inside it. */
  boxed?: boolean;
}

const BOX = "h-13.5 rounded-[0.875rem] bg-cl-inset px-3.5 pt-5.5 pb-1.5";

/** Labelled input with an error message wired up via aria-describedby. */
export function FormField({ id, label, error, hint, boxed, ...inputProps }: FormFieldProps) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={boxed ? "relative grid gap-1.5" : "grid gap-1.5"}>
      <Label htmlFor={id} className={boxed ? "pointer-events-none absolute top-2.5 left-3.75 text-xs font-normal text-cl-ink-2" : undefined}>
        {label}
      </Label>
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={boxed ? BOX : "h-11 sm:h-10"} {...inputProps} />
      {hint && !error && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function FormAlert({ message }: { message: string | null }) {
  // Always rendered so screen readers announce changes to the live region.
  return (
    <div role="alert" aria-live="assertive" className={message ? "rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" : "sr-only"}>
      {message}
    </div>
  );
}
