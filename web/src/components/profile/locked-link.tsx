"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { LinkLock } from "@/features/blocks/link-options";

export const UNLOCK_PATH = "/api/unlock";

const ASK: Record<LinkLock, { heading: string; action: string; note: (age?: string) => string }> = {
  code: { heading: "Enter the code", action: "Unlock", note: () => "This link opens with a code from the page's owner." },
  password: { heading: "Enter the password", action: "Unlock", note: () => "This link opens with a password from the page's owner." },
  birthdate: { heading: "Confirm your age", action: "Continue", note: (age) => `You must be at least ${age} to open this link. Your date of birth is checked and not stored.` },
  sensitive: { heading: "Sensitive content", action: "Continue", note: () => "This link may contain content that isn't appropriate for everyone." },
};

/**
 * A locked link: a button that asks before opening. The page never contains
 * the address; the server returns it once the answer is right
 * (features/links/unlock.ts). In the editor preview the form does nothing.
 */
export function LockedLink({
  profileId,
  blockId,
  rule,
  title,
  lock,
  age,
  note,
  className,
  newTab,
  children,
}: {
  /** Public page only. */
  profileId?: string;
  blockId: string;
  /** The rule that changed this link for the visitor, so the server opens the same address. */
  rule?: number;
  title: string;
  lock: LinkLock;
  age?: string;
  note?: string;
  className: string;
  newTab: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [answer, setAnswer] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const ask = ASK[lock];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    if (!profileId) return setMessage("Visitors unlock the link here.");
    setSending(true);
    setMessage("");
    try {
      const res = await fetch(UNLOCK_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ p: profileId, b: blockId, ...(rule === undefined ? {} : { r: rule }), ...(lock === "sensitive" ? {} : { answer }) }),
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.ok) {
        const { url } = (await res.json()) as { url: string };
        // A new tab opened after waiting is blocked as a pop-up, so the visitor opens it from a link.
        if (newTab) setUrl(url);
        else window.location.assign(url);
        return;
      }
      setMessage(
        res.status === 429
          ? "Too many tries. Wait a few minutes, then try again."
          : res.status === 403
            ? lock === "birthdate"
              ? "You can't open this link yet."
              : `That ${lock} isn't right. Try again.`
            : "This link isn't available right now.",
      );
    } catch {
      setMessage("That didn't work. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
        {children}
        <svg className="pp-lock" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Locked">
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </button>
      <dialog
        ref={dialog}
        className="pp-unlock"
        aria-labelledby={`${id}-title`}
        onClose={() => {
          setAnswer("");
          setMessage("");
          setUrl(null);
        }}
      >
        <form onSubmit={submit} className="pp-unlock-form">
          <h2 id={`${id}-title`}>{ask.heading}</h2>
          <p className="pp-unlock-link">{title}</p>
          <p>{note || ask.note(age)}</p>
          {note && lock === "birthdate" && <p>{ask.note(age)}</p>}
          {lock !== "sensitive" && !url && (
            <label>
              {lock === "birthdate" ? "Date of birth" : lock === "code" ? "Code" : "Password"}
              <input
                type={lock === "birthdate" ? "date" : lock === "password" ? "password" : "text"}
                inputMode={lock === "code" ? "numeric" : undefined}
                autoComplete={lock === "birthdate" ? "bday" : "off"}
                required
                maxLength={lock === "birthdate" ? undefined : 64}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                aria-invalid={message ? true : undefined}
                aria-describedby={`${id}-status`}
              />
            </label>
          )}
          <p role="status" id={`${id}-status`} className="pp-unlock-status">
            {url ? "Unlocked." : message}
          </p>
          <div className="pp-unlock-actions">
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            {url ? (
              <a ref={(a) => a?.focus()} href={url} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={() => dialog.current?.close()}>
                Open link
              </a>
            ) : (
              <button type="submit" disabled={sending}>
                {sending ? "Checking…" : ask.action}
              </button>
            )}
          </div>
        </form>
      </dialog>
    </>
  );
}
