"use client";

import { useId, useState, type FormEvent } from "react";
import { NOTIFY_PATH } from "@/features/presave-notify/rules";

/** One function for every render, so focus is taken once. */
const takeFocus = (element: HTMLElement | null) => element?.focus();

/**
 * Get Notified in a pre-save's pop-up: a button that opens a small form for one release email. Every accepted request
 * gets the same answer. The hidden `website` field is a honeypot. In the editor preview nothing is sent.
 */
export function NotifyForm({ profileId, blockId, news, pass }: {
  /** Public page only. */
  profileId?: string;
  blockId: string;
  /** The email list's consent wording, only while the page can have a list. */
  news?: string;
  /** What unlocking gave, for a locked pre-save. */
  pass?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [join, setJoin] = useState(false);
  const [hp, setHp] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error" | "busy" | "locked">("idle");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileId || state === "sending") return;
    setState("sending");
    try {
      const res = await fetch(NOTIFY_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ p: profileId, b: blockId, email: email.trim(), news: join, ...(pass && { k: pass }), hp }),
        credentials: "same-origin",
        cache: "no-store",
      });
      setState(res.status === 202 ? "done" : res.status === 429 ? "busy" : res.status === 403 ? "locked" : "error");
    } catch {
      setState("error");
    }
  }

  if (!open) {
    return (
      <button type="button" className="pp-notify-button" onClick={() => setOpen(true)}>
        Get Notified
      </button>
    );
  }
  const status = {
    idle: "",
    sending: "",
    done: "Check your email and open the link to confirm.",
    busy: "Too many sign-ups right now. Try again in a few minutes.",
    locked: "Your unlock has run out. Reload the page and unlock it again.",
    error: "That didn't work. Check the address and try again.",
  }[state];
  return (
    // POST, so a submit without JavaScript never puts the address in the URL.
    <form className="pp-notify" method="post" onSubmit={submit} aria-label="Get Notified">
      {state !== "done" && (
        <>
          <label>
            Email address
            <input autoFocus type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby={`${id}-about ${id}-status`} />
          </label>
          {news && (
            <label className="pp-notify-news">
              <input type="checkbox" checked={join} onChange={(e) => setJoin(e.target.checked)} />
              <span>Also join the email list. {news}</span>
            </label>
          )}
          <div className="pp-subscribe-hp" aria-hidden="true">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} />
            </label>
          </div>
          <p id={`${id}-about`}>
            Confirm by email, then we&apos;ll send you one email when it&apos;s out. By continuing you agree to the{" "}
            <a href="/legal/terms" target="_blank" rel="noopener">
              Terms
            </a>{" "}
            and{" "}
            <a href="/legal/privacy" target="_blank" rel="noopener">
              Privacy Policy
            </a>
            .
          </p>
          {!profileId && (
            <span id={`${id}-inert`} className="sr-only">
              Nothing is sent from the editor preview.
            </span>
          )}
          <button type="submit" className="pp-notify-button" disabled={state === "sending"} aria-disabled={!profileId || undefined} aria-describedby={profileId ? undefined : `${id}-inert`}>
            {state === "sending" ? "Sending…" : "Get Notified"}
          </button>
        </>
      )}
      {/* The result takes focus: the field it was asked with is gone. */}
      <p role="status" id={`${id}-status`} tabIndex={-1} ref={state === "done" ? takeFocus : undefined}>
        {status}
      </p>
    </form>
  );
}
