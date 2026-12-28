"use client";

import { useState, type FormEvent } from "react";
import { SUBSCRIBE_PATH } from "@/features/audience/consent";
import type { NameAsk } from "@/features/blocks/link-options";

/** What an email lock asks: whether for a name too, and the consent line, which is stored with the contact. */
export interface EmailAsk {
  name: NameAsk;
  consent: string;
}

/**
 * The email lock's form, in the unlock dialog. It asks for a confirmation email; every accepted request gets the same
 * answer. The hidden `website` field is a honeypot. In the editor preview nothing is sent.
 */
export function EmailUnlock({
  id,
  profileId,
  blockId,
  title,
  note,
  noun,
  ask,
  expired,
  onCancel,
}: {
  id: string;
  /** Public page only. */
  profileId?: string;
  blockId: string;
  title: string;
  note?: string;
  noun: string;
  ask: EmailAsk;
  /** The visitor came back with a pass that no longer works. */
  expired: boolean;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error" | "busy">("idle");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileId || state === "sending") return;
    setState("sending");
    try {
      const res = await fetch(SUBSCRIBE_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ p: profileId, c: "unlock", b: blockId, ...(ask.name !== "off" && { name: name.trim() }), email: email.trim(), hp }),
        credentials: "same-origin",
        cache: "no-store",
      });
      setState(res.status === 202 ? "done" : res.status === 429 ? "busy" : "error");
    } catch {
      setState("error");
    }
  }

  const status = {
    idle: expired ? "That link has run out. Enter your email again." : "",
    sending: "",
    done: `Check your email to unlock this ${noun}.`,
    busy: "Too many tries. Wait a few minutes, then try again.",
    error: "That didn't work. Check what you entered and try again.",
  }[state];

  return (
    <form onSubmit={submit} method="post" className="pp-unlock-form">
      <h2 id={`${id}-title`}>Unlock with your email</h2>
      <p className="pp-unlock-link">{title}</p>
      <p>{note || `Confirm your email address to open this ${noun}.`}</p>
      {state !== "done" && (
        <>
          {ask.name !== "off" && (
            <label>
              {ask.name === "optional" ? "Name (optional)" : "Name"}
              <input type="text" autoComplete="name" required={ask.name === "required"} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          <label>
            Email address
            <input
              // Put here after a pass was refused: the button that had the focus is gone.
              autoFocus={expired}
              type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby={`${id}-consent ${id}-status`} />
          </label>
          <div className="pp-subscribe-hp" aria-hidden="true">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} />
            </label>
          </div>
          <p className="pp-unlock-consent" id={`${id}-consent`}>
            {ask.consent}
          </p>
        </>
      )}
      {/* The result takes focus: the fields it was asked with are gone. */}
      <p role="status" id={`${id}-status`} className="pp-unlock-status" tabIndex={-1} ref={state === "done" ? (p) => p?.focus() : undefined}>
        {status}
      </p>
      {!profileId && (
        <span id={`${id}-inert`} className="sr-only">
          Nothing is sent from the editor preview.
        </span>
      )}
      <div className="pp-unlock-actions" data-done={state === "done" ? "" : undefined}>
        <button type="button" onClick={onCancel}>
          {state === "done" ? "Close" : "Cancel"}
        </button>
        {state !== "done" && (
          <button type="submit" disabled={state === "sending"} aria-disabled={!profileId || undefined} aria-describedby={profileId ? undefined : `${id}-inert`}>
            {state === "sending" ? "Sending…" : "Email me the link"}
          </button>
        )}
      </div>
    </form>
  );
}
