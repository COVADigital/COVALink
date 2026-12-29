"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { TOUCH } from "@/components/admin/styles";
import { FormAlert, FormField } from "@/components/auth/form-field";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { makeResetLinkAction, turnOffTwoStepAction } from "@/features/admin/actions";

const TEXT = {
  off: { title: "Turn off two-step sign-in?", body: "They are signed out everywhere, their AI apps are disconnected, and their password alone signs them in.", action: "Turn off" },
  link: { title: "Make a password reset link?", body: "The link sets a new password, once, within an hour. Whoever has it can use it.", action: "Make link" },
};

/** Ways back in for someone who can't sign in. The server checks the role, the password and the account again. */
export function AccessActions({ user, allowed }: { user: { id: string; name: string }; allowed: { turnOffTwoStep: boolean; resetLink: boolean } }) {
  const router = useRouter();
  const [open, setOpen] = useState<keyof typeof TEXT | null>(null);
  const [error, setError] = useState<{ form?: string; password?: string }>({});
  const [message, setMessage] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const openerRef = useRef<HTMLElement | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const doneRef = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Once the field is enabled again.
  useEffect(() => {
    if (!pending && (error.form || error.password)) passwordRef.current?.focus();
  }, [pending, error]);

  function show(what: keyof typeof TEXT, opener: HTMLElement) {
    openerRef.current = opener;
    doneRef.current = false;
    setError({});
    setMessage("");
    setLink(null);
    setOpen(what);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    if (!password) return setError({ password: "Enter your password" });
    setError({});
    startTransition(async () => {
      try {
        const res = open === "off" ? await turnOffTwoStepAction({ userId: user.id, password }) : await makeResetLinkAction({ userId: user.id, password });
        if (!res.ok) return setError(res.fieldErrors?.password ? { password: res.fieldErrors.password[0] } : { form: res.error });
        if ("url" in res.data) {
          setLink(res.data.url);
          setMessage("Here is the link. It isn't shown again.");
        } else setMessage(`Two-step sign-in is off for ${user.name}.`);
        doneRef.current = true;
        setOpen(null);
        router.refresh();
      } catch {
        setError({ form: "Couldn't reach the server. Check your connection and try again." });
      }
    });
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link!);
      setMessage("Copied.");
    } catch {
      setMessage("Couldn't copy. Select the link and copy it.");
    }
  }

  if (!allowed.turnOffTwoStep && !allowed.resetLink && !message) return null;
  return (
    <section aria-labelledby="access-heading" className="grid gap-3 rounded-xl border bg-card p-5">
      <h2 id="access-heading" className="text-sm font-medium">
        Can&apos;t sign in?
      </h2>
      <p className="text-sm text-muted-foreground">First make sure it&apos;s really them who is asking, for example with a call.</p>
      <div className="flex flex-wrap gap-2">
        {allowed.turnOffTwoStep && (
          <Button variant="outline" className="min-h-11 sm:min-h-8" onClick={(e) => show("off", e.currentTarget)}>
            Turn off two-step sign-in
          </Button>
        )}
        {allowed.resetLink && (
          <Button variant="outline" className="min-h-11 sm:min-h-8" onClick={(e) => show("link", e.currentTarget)}>
            Make a password reset link
          </Button>
        )}
      </div>
      <p ref={statusRef} tabIndex={-1} role="status" data-testid="access-status" className="text-sm outline-none empty:hidden">
        {message}
      </p>
      {link && (
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 rounded-md bg-muted px-2.5 py-2 text-sm break-all select-all" data-testid="reset-link">
            {link}
          </code>
          <Button variant="outline" className="min-h-11 sm:min-h-8" onClick={copy}>
            Copy link
          </Button>
        </div>
      )}
      <AlertDialog open={open !== null} onOpenChange={(next) => !next && !pending && setOpen(null)}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            (doneRef.current ? statusRef.current : openerRef.current)?.focus();
          }}
        >
          {open && (
            <form onSubmit={submit} noValidate className="grid gap-4">
              <AlertDialogHeader>
                <AlertDialogTitle>{TEXT[open].title}</AlertDialogTitle>
                <AlertDialogDescription>{TEXT[open].body}</AlertDialogDescription>
              </AlertDialogHeader>
              <FormAlert message={error.form ?? null} />
              <FormField ref={passwordRef} id="access-password" name="password" label="Your own password" type="password" autoComplete="current-password" error={error.password} disabled={pending} />
              <AlertDialogFooter>
                <AlertDialogCancel className={TOUCH} disabled={pending}>
                  Cancel
                </AlertDialogCancel>
                <Button type="submit" className={TOUCH} disabled={pending}>
                  {pending ? "One moment…" : TEXT[open].action}
                </Button>
              </AlertDialogFooter>
            </form>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
