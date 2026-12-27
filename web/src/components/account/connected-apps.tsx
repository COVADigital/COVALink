"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { PILL_INK, PILL_LINE } from "@/components/editor/content/pill";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { changeAppProfilesAction, disconnectAppAction } from "@/features/connected-apps/actions";
import type { ActionResult } from "@/lib/errors";
import { ProfileTicks, tickedIn, type TickProfile } from "./profile-ticks";

export interface ConnectedApp {
  clientId: string;
  name: string;
  /** Dates as shown. */
  connected: string;
  lastUsed: string | null;
  profileIds: string[];
}

const DIALOG =
  "max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.5rem] p-6 *:data-[slot=dialog-close]:top-3 *:data-[slot=dialog-close]:right-3 *:data-[slot=dialog-close]:size-11 *:data-[slot=dialog-close]:rounded-full";

/** The address to paste into an AI app. */
export function AppAddress({ url }: { url: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Copied.");
    } catch {
      setMessage("Couldn't copy. Select the address and copy it.");
    }
  }
  return (
    <div className="grid gap-2">
      <p className="text-sm text-cl-ink-2">Add this address to your AI app as an MCP server, then sign in when it asks.</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 rounded-cl-md bg-cl-inset px-2.5 py-2 text-sm break-all select-all">{url}</code>
        <button type="button" className={PILL_LINE} onClick={copy}>
          Copy address
        </button>
      </div>
      <p role="status" className="text-sm text-cl-ink-2 empty:hidden">
        {message}
      </p>
    </div>
  );
}

/** The apps this account allowed, each with its profiles and a way out. */
export function ConnectedApps({ apps, profiles }: { apps: ConnectedApp[]; profiles: TickProfile[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ app: ConnectedApp; what: "profiles" | "disconnect" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [pending, startTransition] = useTransition();
  const statusRef = useRef<HTMLParagraphElement>(null);
  const doneRef = useRef(false);

  function show(app: ConnectedApp, what: "profiles" | "disconnect") {
    setError(null);
    setAnnounce("");
    doneRef.current = false;
    setOpen({ app, what });
  }

  function send(work: () => Promise<ActionResult<void>>, done: string) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await work();
        if (!res.ok) return setError(res.error);
        doneRef.current = true;
        setOpen(null);
        setAnnounce(done);
        router.refresh();
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const app = open!.app;
    const chosen = tickedIn(event.currentTarget);
    if (!chosen.length) return setError("Tick at least one profile, or disconnect the app.");
    send(() => changeAppProfilesAction({ clientId: app.clientId, profiles: chosen }), `Saved the profiles ${app.name} can read.`);
  }

  const names = (app: ConnectedApp) => profiles.filter((p) => app.profileIds.includes(p.id)).map((p) => p.label).join(", ");
  return (
    <>
      {apps.length === 0 ? (
        <p className="text-sm text-cl-ink-2">No apps are connected.</p>
      ) : (
        <ul className="grid gap-4">
          {apps.map((app) => (
            <li key={app.clientId} className="grid gap-2 border-t border-cl-line pt-4" data-testid="connected-app">
              <h3 className="font-medium wrap-anywhere">{app.name}</h3>
              <p className="text-sm wrap-anywhere">Can read: {names(app) || "no profiles"}</p>
              <p className="text-sm text-cl-ink-2">
                Connected {app.connected}. {app.lastUsed ? `Last used ${app.lastUsed}.` : "Not used yet."}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={PILL_LINE} aria-label={`Change profiles for ${app.name}`} disabled={!profiles.length} onClick={() => show(app, "profiles")}>
                  Change profiles
                </button>
                <button type="button" className={PILL_LINE} aria-label={`Disconnect ${app.name}`} onClick={() => show(app, "disconnect")}>
                  Disconnect
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p ref={statusRef} role="status" tabIndex={-1} className="text-sm outline-none empty:hidden">
        {announce}
      </p>
      <Dialog open={open !== null} onOpenChange={(next) => !next && !pending && setOpen(null)}>
        <DialogContent
          className={DIALOG}
          onCloseAutoFocus={(e) => {
            // The button that opened the dialog may be gone with its app.
            if (!doneRef.current) return;
            e.preventDefault();
            statusRef.current?.focus();
          }}
        >
          {open?.what === "profiles" && (
            <form onSubmit={save} className="grid gap-4">
              <DialogHeader>
                <DialogTitle className="pr-10 text-xl font-semibold">Change profiles</DialogTitle>
                <DialogDescription className="wrap-anywhere">Choose what {open.app.name} can read.</DialogDescription>
              </DialogHeader>
              <ProfileTicks legend="Profiles" profiles={profiles} ticked={open.app.profileIds} disabled={pending} />
              <FormAlert message={error} />
              <button type="submit" className={`${PILL_INK} h-11 w-full`} disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
            </form>
          )}
          {open?.what === "disconnect" && (
            <div className="grid gap-4">
              <DialogHeader>
                <DialogTitle className="pr-10 text-xl leading-tight font-semibold wrap-anywhere">Disconnect {open.app.name}?</DialogTitle>
                <DialogDescription>It stops reading your profiles at once. What it already read stays with the company that runs it.</DialogDescription>
              </DialogHeader>
              <FormAlert message={error} />
              <button
                type="button"
                className={`${PILL_INK} h-11 w-full`}
                disabled={pending}
                onClick={() => send(() => disconnectAppAction({ clientId: open.app.clientId }), `Disconnected ${open.app.name}.`)}
              >
                {pending ? "Disconnecting…" : "Disconnect"}
              </button>
              <button type="button" className={`${PILL_LINE} h-11 w-full`} disabled={pending} onClick={() => setOpen(null)}>
                Cancel
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
