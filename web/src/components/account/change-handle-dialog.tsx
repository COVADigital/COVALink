"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { FormAlert, FormField } from "@/components/auth/form-field";
import { PILL_INK, PILL_LINE } from "@/components/editor/content/pill";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { updateProfileMetaAction } from "@/features/profiles/actions";
import { handleSchema } from "@/features/profiles/handle";

const PRIMARY = `${PILL_INK} h-11 w-full`;
const SECONDARY = `${PILL_LINE} h-11 w-full`;

/**
 * Changes a profile's handle in two steps: enter it, then review that the old
 * address stops working. The Server Action checks ownership, the format,
 * reserved and taken handles; the check here only gives quick feedback.
 * Mounted only while open, so every opening starts from the current handle.
 */
export function ChangeHandleDialog({
  open,
  onOpenChange,
  onChanged,
  profileId,
  label,
  handle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: (handle: string) => void;
  profileId: string;
  label: string;
  handle: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState(handle);
  const [review, setReview] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fieldRef = useRef<HTMLInputElement>(null);

  // After the server refuses the handle, the dialog steps back: put focus on the field so its error is read.
  useEffect(() => {
    if (review === null && (error || formError)) fieldRef.current?.focus();
  }, [review, error, formError]);

  function change(next: boolean) {
    if (!pending) onOpenChange(next);
  }

  function toReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = handleSchema.safeParse(value);
    // Focus directly: the same message twice doesn't re-render, so the effect below wouldn't run again.
    const refuse = (message?: string) => (setError(message), fieldRef.current?.focus());
    if (!parsed.success) return refuse(parsed.error.issues[0]?.message);
    if (parsed.data === handle) return refuse("That's already this profile's handle.");
    setError(undefined);
    setReview(parsed.data);
  }

  function confirm() {
    if (!review) return;
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await updateProfileMetaAction(profileId, { handle: review });
        if (!result.ok) {
          setError(result.fieldErrors?.handle?.[0]);
          setFormError(result.fieldErrors?.handle ? null : result.error);
          setReview(null);
          return;
        }
        onChanged(result.data.handle);
        onOpenChange(false);
        router.refresh();
      } catch {
        setFormError("Couldn't reach the server. Check your connection and try again.");
        setReview(null);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.5rem] p-6 *:data-[slot=dialog-close]:top-3 *:data-[slot=dialog-close]:right-3 *:data-[slot=dialog-close]:size-11 *:data-[slot=dialog-close]:rounded-full">
        {review === null ? (
          <form onSubmit={toReview} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle className="pr-10 text-xl font-semibold">Change handle</DialogTitle>
              <DialogDescription>The handle is the address of {label}&apos;s public page.</DialogDescription>
            </DialogHeader>
            <FormAlert message={formError} />
            <FormField
              boxed
              ref={fieldRef}
              id={`handle-${profileId}`}
              label="New handle"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              error={error}
              hint="Changing your handle also changes your page address."
            />
            <div className="grid gap-2.5">
              <button type="submit" className={PRIMARY} disabled={!value.trim()}>
                Review handle change
              </button>
              <button type="button" className={SECONDARY} onClick={() => change(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle className="pr-10 text-xl leading-tight font-semibold wrap-anywhere">
                Change /{handle} to /{review}?
              </DialogTitle>
              <DialogDescription className="wrap-anywhere">
                /{handle} stops working at once and the page moves to /{review}. Links and QR codes you shared before will break.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2.5">
              <button type="button" className={PRIMARY} disabled={pending} onClick={confirm}>
                {pending ? "Changing…" : "Change handle"}
              </button>
              <button type="button" className={SECONDARY} disabled={pending} onClick={() => setReview(null)}>
                Back
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
