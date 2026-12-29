"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { FormAlert, FormField } from "@/components/auth/form-field";
import { PILL_INK, PILL_LINE } from "@/components/editor/content/pill";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AppSetup, TwoStepState } from "@/features/account/two-step";
import {
  confirmAppAction,
  confirmEmailAction,
  forgetDevicesAction,
  newBackupCodesAction,
  sendChangeCodeAction,
  startAppAction,
  startEmailAction,
  turnOffAction,
} from "@/features/account/two-step-actions";
import type { ActionResult } from "@/lib/errors";

type Change = "app" | "email" | "off" | "codes";
/** `prove`: password and current code; `scan` and `mailed`: the new method's first code; `saved`: backup codes, shown once. */
type Step = { at: "prove" } | { at: "scan"; setup: AppSetup } | { at: "mailed" } | { at: "saved"; codes: string[] };

const TITLES: Record<Change, string> = {
  app: "Use an authenticator app",
  email: "Get codes by email",
  off: "Turn off two-step sign-in?",
  codes: "Make new backup codes",
};
const INTRO: Record<Change, string> = {
  app: "You'll scan a QR code with an app such as Google Authenticator, 1Password or Bitwarden.",
  email: "We'll email you a code each time you sign in. An authenticator app is safer.",
  off: "Signing in will need only your password. Your other devices are signed out.",
  codes: "The old backup codes stop working.",
};
const DONE: Record<Change, string> = {
  app: "Two-step sign-in is on, with your authenticator app. Your other devices have been signed out.",
  email: "Two-step sign-in is on, with codes by email. Your other devices have been signed out.",
  off: "Two-step sign-in is off. Your other devices have been signed out.",
  codes: "You have new backup codes.",
};
const DIALOG =
  "max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.5rem] p-6 *:data-[slot=dialog-close]:top-3 *:data-[slot=dialog-close]:right-3 *:data-[slot=dialog-close]:size-11 *:data-[slot=dialog-close]:rounded-full";
const CODE_FIELD = { autoComplete: "one-time-code", inputMode: "numeric" } as const;

/** An app user may type a backup code in the same field. */
const proofOf = (method: "app" | "email", code: string) => ({ kind: method === "app" && !/^\s*(\d\s*){0,7}$/.test(code) ? "backup" : "code", code });

/** Two-step sign-in on the Account page: a row per method and the trusted devices. Every change asks for the password. */
export function TwoStep({ state }: { state: TwoStepState }) {
  const router = useRouter();
  const [change, setChange] = useState<Change | null>(null);
  const [step, setStep] = useState<Step>({ at: "prove" });
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string>();
  const [note, setNote] = useState("");
  const [announce, setAnnounce] = useState("");
  const [pending, startTransition] = useTransition();
  /** While the dialog is open, the method it started from: the page behind it refreshes halfway. */
  const [method, setMethod] = useState(state.method);
  const openerRef = useRef<HTMLElement | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const doneRef = useRef(false);
  const stepRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (step.at !== "prove") stepRef.current?.querySelector<HTMLElement>("input, h3")?.focus();
  }, [step]);

  function open(what: Change, opener: HTMLElement) {
    openerRef.current = opener;
    doneRef.current = false;
    setMethod(state.method);
    setStep({ at: "prove" });
    setError(null);
    setPasswordError(undefined);
    setNote("");
    setAnnounce("");
    setChange(what);
  }
  function finish(what: Change) {
    doneRef.current = true;
    setAnnounce(DONE[what]);
    setChange(null);
    router.refresh();
  }
  function run<T>(work: () => Promise<ActionResult<T>>, done: (data: T) => void) {
    setError(null);
    setPasswordError(undefined);
    setNote("");
    startTransition(async () => {
      try {
        const res = await work();
        if (res.ok) return done(res.data);
        if (res.fieldErrors?.password) setPasswordError(res.fieldErrors.password[0]);
        else setError(res.error);
        // The button that had focus was disabled meanwhile.
        const field = step.at !== "prove" ? "two-step-code" : method && !res.fieldErrors?.password ? "two-step-proof" : "two-step-password";
        document.getElementById(field)?.focus();
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  function prove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = { password: String(form.get("password") ?? ""), ...(method ? { proof: proofOf(method, String(form.get("code") ?? "")) } : {}) };
    if (change === "app") run(() => startAppAction(input), (setup) => setStep({ at: "scan", setup }));
    if (change === "email") run(() => startEmailAction(input), () => setStep({ at: "mailed" }));
    if (change === "off") run(() => turnOffAction(input), () => finish("off"));
    if (change === "codes") run(() => newBackupCodesAction(input), (codes) => setStep({ at: "saved", codes }));
  }
  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    if (step.at === "scan") run(() => confirmAppAction({ code }), (codes) => setStep({ at: "saved", codes }));
    else run(() => confirmEmailAction({ code }), () => finish("email"));
  }
  const forget = () =>
    run(forgetDevicesAction, () => {
      setAnnounce("Every device asks for a code again.");
      router.refresh();
      statusRef.current?.focus();
    });

  const { trustedDevices: devices, backupCodes } = state;
  return (
    <div className="grid gap-4" id="two-step">
      <Row title="Authenticator app" on={state.method === "app"} text={state.method === "app" ? codesLeft(backupCodes) : "The safer choice. An app on your phone shows a new code every 30 seconds."}>
        {state.method === "app" ? (
          <>
            <button type="button" className={PILL_LINE} onClick={(e) => open("codes", e.currentTarget)}>
              New backup codes
            </button>
            <button type="button" className={PILL_LINE} onClick={(e) => open("off", e.currentTarget)}>
              Turn off
            </button>
          </>
        ) : (
          <button type="button" className={PILL_LINE} onClick={(e) => open("app", e.currentTarget)}>
            {state.method ? "Use an app instead" : "Set up app"}
          </button>
        )}
      </Row>
      <Row title="Codes by email" on={state.method === "email"} text={state.canMail ? "We email you a code when you sign in." : "Not available: this site can't send email."}>
        {state.method === "email" ? (
          <button type="button" className={PILL_LINE} onClick={(e) => open("off", e.currentTarget)}>
            Turn off
          </button>
        ) : (
          state.canMail && (
            <button type="button" className={PILL_LINE} onClick={(e) => open("email", e.currentTarget)}>
              {state.method ? "Use email instead" : "Set up email"}
            </button>
          )
        )}
      </Row>
      {state.method && (
        <Row title="Trusted devices" text={devices ? `${devices === 1 ? "1 device doesn't" : `${devices} devices don't`} ask for a code.` : "Every device asks for a code."}>
          {devices > 0 && (
            <button type="button" className={PILL_LINE} disabled={pending} onClick={forget}>
              Forget all
            </button>
          )}
        </Row>
      )}
      <p ref={statusRef} role="status" tabIndex={-1} className="text-sm outline-none empty:hidden">
        {announce}
      </p>
      {!change && <FormAlert message={error} />}

      <Dialog open={change !== null} onOpenChange={(next) => !next && !pending && (step.at === "saved" ? finish(change!) : setChange(null))}>
        <DialogContent
          className={DIALOG}
          // The codes are shown once: only the button closes them.
          onInteractOutside={(e) => step.at === "saved" && e.preventDefault()}
          onEscapeKeyDown={(e) => step.at === "saved" && e.preventDefault()}
          showCloseButton={step.at !== "saved"}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            (doneRef.current ? statusRef.current : openerRef.current)?.focus();
          }}
        >
          {change && (
            <>
              <DialogHeader>
                <DialogTitle className="pr-10 text-xl font-semibold">{step.at === "saved" ? "Save your backup codes" : TITLES[change]}</DialogTitle>
                <DialogDescription>
                  {step.at === "prove" && INTRO[change]}
                  {step.at === "scan" && "Scan this with your app, then enter the code it shows."}
                  {step.at === "mailed" && "We emailed you a code. Enter it to turn this on."}
                  {step.at === "saved" && "Each code signs you in once, if you lose your phone. They aren't shown again."}
                </DialogDescription>
              </DialogHeader>
              <FormAlert message={error} />
              {step.at === "prove" ? (
                <form key="prove" onSubmit={prove} noValidate className="grid gap-3">
                  <FormField boxed id="two-step-password" name="password" label="Password" type="password" autoComplete="current-password" error={passwordError} />
                  {method && (
                    <FormField
                      boxed
                      id="two-step-proof"
                      name="code"
                      label="Current code"
                      maxLength={32}
                      autoComplete="one-time-code"
                      inputMode={method === "email" ? "numeric" : undefined}
                      hint={method === "app" ? "From your authenticator app, or a backup code." : "Send yourself a code first."}
                    />
                  )}
                  {method === "email" && (
                    <button type="button" className={`${PILL_LINE} w-fit`} disabled={pending} onClick={() => run(sendChangeCodeAction, () => setNote("We emailed you a code."))}>
                      Email me a code
                    </button>
                  )}
                  <button type="submit" className={`${PILL_INK} h-11`} disabled={pending}>
                    {pending ? "One moment…" : change === "off" ? "Turn off" : "Continue"}
                  </button>
                </form>
              ) : (
                <div ref={stepRef} className="grid min-w-0 gap-3">
                  {step.at === "saved" ? (
                    <BackupCodes codes={step.codes} onDone={() => finish(change)} />
                  ) : (
                    <form key={step.at} onSubmit={confirm} noValidate className="grid gap-3">
                      {step.at === "scan" && (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element -- made on the server for this dialog */}
                          <img src={step.setup.qr} alt="QR code for your authenticator app" width={192} height={192} className="size-48 justify-self-center rounded-lg bg-white p-2" />
                          <p className="text-sm">
                            Can&apos;t scan it? Enter this key in the app:{" "}
                            <code className="font-mono wrap-anywhere select-all" data-testid="two-step-secret">
                              {step.setup.secret}
                            </code>
                          </p>
                        </>
                      )}
                      <FormField boxed id="two-step-code" name="code" label="6-digit code" maxLength={32} {...CODE_FIELD} />
                      <button type="submit" className={`${PILL_INK} h-11`} disabled={pending}>
                        {pending ? "Checking…" : "Turn on"}
                      </button>
                    </form>
                  )}
                </div>
              )}
              <p role="status" className="text-sm empty:hidden">
                {note}
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const codesLeft = (n: number | null) => (n === null ? "Your backup codes can't be read. Make new ones." : n === 0 ? "You have no backup codes left. Make new ones." : `${n} backup ${n === 1 ? "code" : "codes"} left.`);

function Row({ title, on, text, children }: { title: string; on?: boolean; text: string; children: ReactNode }) {
  return (
    <div className="grid justify-items-start gap-3 border-t border-cl-line pt-4">
      <div className="grid gap-1">
        <h3 className="flex items-center gap-2 text-base font-medium">
          {title}
          {on && <span className="rounded-full bg-cl-ink px-2 py-0.5 text-xs text-cl-surface">On</span>}
        </h3>
        <p className="text-sm text-cl-ink-2">{text}</p>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">{children}</div>
    </div>
  );
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [message, setMessage] = useState("");
  const text = codes.join("\n");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied.");
    } catch {
      setMessage("Couldn't copy. Select the codes and copy them.");
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([`COVALink backup codes for ${window.location.host}\n\n${text}\n`], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "covalink-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <h3 tabIndex={-1} className="sr-only">
        Backup codes
      </h3>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-cl-md bg-cl-inset p-3 font-mono text-sm" data-testid="backup-codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PILL_LINE} onClick={copy}>
          Copy
        </button>
        <button type="button" className={PILL_LINE} onClick={download}>
          Download
        </button>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {message}
      </p>
      <button type="button" className={`${PILL_INK} h-11`} onClick={onDone}>
        I&apos;ve saved them
      </button>
    </>
  );
}
