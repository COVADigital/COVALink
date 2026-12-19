"use client";

import { ChevronLeft, GripVertical, X, type LucideIcon } from "lucide-react";
import { AlertDialog as AlertPrimitive, Dialog as DialogPrimitive } from "radix-ui";
import { useState, type ComponentProps, type ReactNode } from "react";

/** Small shared pieces of the Content panel: round buttons, pills, fields with the label inside, and dialogs. */

const ring = "outline-none focus-visible:ring-2 focus-visible:ring-cl-accent";
export const PILL = `inline-flex min-h-10 max-ed-lg:min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium ${ring} disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0`;
export const PILL_INK = `${PILL} bg-cl-ink text-cl-surface hover:bg-cl-ink/88`;
export const PILL_QUIET = `${PILL} bg-cl-inset text-cl-ink hover:bg-cl-line`;
export const PILL_LINE = `${PILL} border border-cl-line bg-cl-surface hover:bg-cl-inset`;
const PILL_DANGER = `${PILL} bg-cl-danger text-cl-surface hover:bg-cl-danger/88`;
const OVERLAY = "fixed inset-0 z-50 bg-black/55 motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0";
/** A whole-row button inside a panel or dialog. */
export const ROW = `flex w-full items-center gap-3 rounded-xl px-2 text-left ${ring} hover:bg-cl-inset disabled:cursor-not-allowed disabled:opacity-50`;
/** A choice drawn as a card around its radio button. */
export const CARD_CHOICE =
  "relative cursor-pointer rounded-2xl border border-cl-line bg-cl-surface hover:border-cl-line-strong has-checked:border-cl-ink has-checked:shadow-[inset_0_0_0_1px_var(--cl-ink)] has-focus-visible:ring-2 has-focus-visible:ring-cl-accent has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-cl-surface has-disabled:cursor-not-allowed has-disabled:opacity-50";

/** A 32 px circle with a 40 px target (44 px below 75rem). Its name is also its tooltip. */
export function IconCircle({ Icon, label, quiet = false, className = "", ...props }: { Icon: LucideIcon; label: string; quiet?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`relative grid size-8 min-h-8! shrink-0 place-items-center rounded-full text-cl-ink after:absolute after:-inset-1 max-ed-lg:size-11 max-ed-lg:min-h-11! max-ed-lg:after:hidden ${quiet ? "hover:bg-cl-inset data-[state=open]:bg-cl-inset" : "bg-cl-inset hover:bg-cl-line data-[state=open]:bg-cl-line"} ${ring} disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      {...props}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}

/** The handle that drags a row, by pointer or from the keyboard. Its target is 44 px wide below 75rem. */
export function DragHandle({ label, className = "", ...props }: { label: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={`Drag to reorder “${label}”`}
      className={`relative grid h-10 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-lg text-cl-ink-2 hover:bg-cl-inset hover:text-cl-ink ${ring} disabled:cursor-not-allowed disabled:opacity-50 max-ed-lg:h-11 max-ed-lg:w-8 max-ed-lg:after:absolute max-ed-lg:after:-inset-x-1.5 max-ed-lg:after:inset-y-0 ${className}`}
      {...props}
    >
      <GripVertical className="size-4" aria-hidden="true" />
    </button>
  );
}

/** The top of a panel screen: an optional back button, its title, and round actions at the right. */
export function PanelHeader({ title, back, children }: { title: ReactNode; back?: { id?: string; label: string; onClick: () => void }; children?: ReactNode }) {
  return (
    <div className="flex min-h-15.5 items-center gap-1.5 bg-cl-surface max-ed-lg:bg-transparent ed-lg:sticky ed-lg:top-0 ed-lg:z-10 ed-lg:min-h-15 ed-lg:pt-6">
      {back && <IconCircle id={back.id} Icon={ChevronLeft} label={back.label} onClick={back.onClick} className="mr-1.5" />}
      <h2 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

type FieldProps = {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  /** Shows how many characters are used, once most of them are. */
  limit?: number;
  value: string;
  action?: ReactNode;
  /** A tinted box without a border, for dialogs. */
  filled?: boolean;
} & (({ rows: number } & Omit<ComponentProps<"textarea">, "value" | "id" | "rows">) | ({ rows?: undefined } & Omit<ComponentProps<"input">, "value" | "id">));

/** A text field with its label inside the box. */
export function Field({ id, label, error, hint, limit, value, action, filled, className = "", ...props }: FieldProps) {
  const note = error ?? hint;
  const count = limit !== undefined && value.length > limit * 0.8;
  const shared = {
    id,
    value,
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": [note && `${id}-note`, count && `${id}-count`].filter(Boolean).join(" ") || undefined,
    className: `block w-full rounded-xl bg-transparent px-3.5 pt-5 pb-1 text-sm outline-none max-ed-lg:text-base ${action ? "pr-12" : ""}`,
  };
  return (
    <div className={`grid gap-1 ${className}`}>
      <div
        className={`relative border ${filled ? "rounded-lg bg-cl-inset" : "rounded-xl bg-cl-surface"} focus-within:border-cl-accent focus-within:ring-2 focus-within:ring-cl-accent/40 has-disabled:opacity-60 ${error ? "border-cl-danger" : filled ? "border-transparent" : "border-cl-line-strong"}`}
      >
        <label htmlFor={id} className="pointer-events-none absolute top-1 left-3.5 text-xs text-cl-ink-2">
          {label}
        </label>
        {props.rows === undefined ? <input {...(props as ComponentProps<"input">)} {...shared} /> : <textarea {...(props as ComponentProps<"textarea">)} {...shared} />}
        {action && <div className="absolute top-1/2 right-2 -translate-y-1/2">{action}</div>}
      </div>
      {(note || count) && (
        <div className="flex gap-3 px-1 text-xs text-cl-ink-2">
          {note && (
            <p id={`${id}-note`} className={error ? "text-cl-danger" : undefined}>
              {note}
            </p>
          )}
          {count && (
            <p id={`${id}-count`} className={`ml-auto tabular-nums ${value.length > limit ? "text-cl-danger" : ""}`}>
              <span className="sr-only">Characters used: </span>
              {value.length} / {limit}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** A centred dialog over a dimmed page. Focus goes back to what opened it, unless `onCloseAutoFocus` takes over. */
export function EditorDialog({
  open,
  onClose,
  title,
  back,
  width = "max-w-108",
  divider = false,
  left = false,
  children,
  onCloseAutoFocus,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  back?: () => void;
  width?: string;
  divider?: boolean;
  /** Puts the title at the left instead of the middle. */
  left?: boolean;
  children: ReactNode;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  // Taken while opening renders: a field with `autoFocus` has the focus before any open event.
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={OVERLAY} />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            onCloseAutoFocus?.(e);
            if (e.defaultPrevented) return;
            e.preventDefault();
            opener?.focus();
          }}
          className={`editor-scope fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl bg-cl-surface text-sm text-cl-ink shadow-[0_8px_40px_rgb(0_0_0/0.16)] outline-none motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0 motion-safe:data-open:zoom-in-97 ${width}`}
        >
          <div className={`relative flex shrink-0 items-center ${left ? "min-h-14 pt-2 pr-14 pl-5" : `${divider ? "min-h-16.75" : "min-h-15.5"} justify-center px-14`} ${divider ? "border-b border-cl-line" : ""}`}>
            {back && <IconCircle Icon={ChevronLeft} quiet label="Back" onClick={back} className="absolute! left-3.5" />}
            <DialogPrimitive.Title className={`truncate font-semibold ${left ? "text-lg" : "text-base"}`}>{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <IconCircle Icon={X} quiet={!divider} label="Close" className="absolute! right-3.5" />
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Asks before something is deleted. Mounted only while it asks. */
export function ConfirmDialog({
  title,
  text,
  action,
  cancel = "Cancel",
  onConfirm,
  onClose,
  onCloseAutoFocus,
}: {
  title: string;
  text: string;
  action: string;
  cancel?: string;
  onConfirm: () => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <AlertPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <AlertPrimitive.Portal>
        <AlertPrimitive.Overlay className={OVERLAY} />
        <AlertPrimitive.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="editor-scope fixed top-1/2 left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-93 -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-cl-surface px-6.5 py-7 text-sm text-cl-ink shadow-[0_8px_40px_rgb(0_0_0/0.16)] outline-none"
        >
          <AlertPrimitive.Title className="text-xl font-bold">{title}</AlertPrimitive.Title>
          <AlertPrimitive.Description className="mt-1 text-cl-ink-2">{text}</AlertPrimitive.Description>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <AlertPrimitive.Cancel className={PILL_LINE}>{cancel}</AlertPrimitive.Cancel>
            <AlertPrimitive.Action className={PILL_DANGER} onClick={onConfirm}>
              {action}
            </AlertPrimitive.Action>
          </div>
        </AlertPrimitive.Content>
      </AlertPrimitive.Portal>
    </AlertPrimitive.Root>
  );
}
