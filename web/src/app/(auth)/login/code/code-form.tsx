"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { FormAlert, FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import type { WaitingSignIn } from "@/features/account/two-step";
import { finishSignInAction, sendSignInCodeAction } from "@/features/account/two-step-actions";
import { safeInternalPath } from "@/lib/validation/url";

const UNREACHABLE = "Couldn't reach the server. Check your connection and try again.";
const link = "inline-flex min-h-11 items-center justify-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";

/** The second step of signing in. The browser's address keeps where to go next, or an app's request, through a reload. */
export function CodeForm({ waiting: now }: { waiting: WaitingSignIn | null }) {
  const params = useSearchParams();
  // As the page was opened: once the code is right the server has nothing waiting, while this is still going on.
  const [waiting] = useState(now);
  const [backup, setBackup] = useState(false);
  const unsent = useSyncExternalStore(
    () => () => {},
    () => window.location.hash === "#unsent",
    () => false,
  );
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [appExpired, setAppExpired] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => inputRef.current?.focus(), [backup]);
  useEffect(() => {
    if (appExpired) doneRef.current?.focus();
  }, [appExpired]);

  const next = safeInternalPath(params.get("next"));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setNote("");
    startTransition(async () => {
      try {
        const res = await finishSignInAction({
          proof: { kind: backup ? "backup" : "code", code: String(form.get("code") ?? "") },
          trustDevice: form.get("trust") === "on",
          ...(params.get("sig") ? { query: window.location.search.slice(1) } : {}),
        });
        if (!res.ok) {
          setError(res.error);
          inputRef.current?.select();
          return;
        }
        if (res.data.appExpired) return setAppExpired(true);
        setLeaving(true);
        window.location.replace(res.data.url ?? next);
      } catch {
        setError(UNREACHABLE);
      }
    });
  }

  function sendAgain() {
    setError(null);
    setNote("");
    startTransition(async () => {
      try {
        const res = await sendSignInCodeAction();
        if (!res.ok) return setError(res.error);
        window.history.replaceState(null, "", window.location.pathname + window.location.search); // drops #unsent
        setNote("We sent a new code. Only the newest one works.");
      } catch {
        setError(UNREACHABLE);
      }
    });
  }

  if (appExpired) {
    return (
      <div className="grid gap-4 text-sm">
        <p ref={doneRef} tabIndex={-1} role="status" className="outline-none">
          You&apos;re signed in, but the request from your app has expired. Go back to your app and connect again.
        </p>
        <Button asChild size="lg" className="h-11">
          <Link href="/dashboard">Go to your dashboard</Link>
        </Button>
      </div>
    );
  }

  if (!waiting) {
    return (
      <div className="grid gap-4 text-sm" data-testid="no-waiting-sign-in">
        <p>No sign-in is waiting for a code. Codes have to be entered within 10 minutes of the password.</p>
        <Button asChild size="lg" className="h-11">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  const busy = pending || leaving;

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <p className="text-sm wrap-anywhere text-muted-foreground">
        {backup
          ? "Enter one of the backup codes you saved. Each works once."
          : waiting.method === "app"
            ? "Open your authenticator app and enter the code for this site."
            : waiting.canMail
              ? unsent
                ? "We couldn't email you a code. If you asked for several, wait 10 minutes and send a new one."
                : `Enter the code we emailed to ${waiting.sentTo}.`
              : "This site can't send email right now. Ask your administrator to turn off two-step sign-in for you."}
      </p>
      <FormAlert message={error} />
      <FormField
        key={backup ? "backup" : "code"}
        ref={inputRef}
        id="code"
        name="code"
        label={backup ? "Backup code" : "6-digit code"}
        required
        maxLength={32}
        {...(backup ? { autoComplete: "off", autoCapitalize: "none", spellCheck: false } : { autoComplete: "one-time-code", inputMode: "numeric" })}
      />
      <label htmlFor="trust" className="flex min-h-11 w-fit items-center gap-3 text-sm">
        <input id="trust" name="trust" type="checkbox" className="size-4 accent-primary" />
        Don&apos;t ask on this device for 30 days
      </label>
      <Button type="submit" size="lg" className="h-11 sm:h-10" disabled={busy}>
        {busy ? "Checking…" : "Continue"}
      </Button>
      <p role="status" className="text-center text-sm empty:hidden">
        {note}
      </p>
      <div className="grid">
        {waiting.method === "app" && (
          <button type="button" className={link} disabled={busy} onClick={() => (setError(null), setBackup((b) => !b))}>
            {backup ? "Use your authenticator app" : "Use a backup code"}
          </button>
        )}
        {waiting.method === "email" && waiting.canMail && (
          <button type="button" className={link} disabled={busy} onClick={sendAgain}>
            Send a new code
          </button>
        )}
        <Link href="/login" className={link}>
          Back to sign in
        </Link>
      </div>
    </form>
  );
}
