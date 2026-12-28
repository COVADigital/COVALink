"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import type { LinkLock } from "@/features/blocks/link-options";
import { EmailUnlock, type EmailAsk } from "./email-unlock";
import { onPass, takePass } from "./unlock-return";

export const UNLOCK_PATH = "/api/unlock";
/** An unlock's pass is given up this long before the server would, for the time its answer took. */
export const PASS_MARGIN = 30_000;
/** As long as the server's pass lasts (features/links/pass.ts, which is server-only). */
const PASS_SECONDS = 3600;

// `EmailUnlock` asks for the email; the texts here are for the visitor back from confirming it.
const ASK: Record<LinkLock, { heading: string; action: string; note: (noun: string, age?: string) => string }> = {
  code: { heading: "Enter the code", action: "Unlock", note: (noun) => `This ${noun} opens with a code from the page's owner.` },
  password: { heading: "Enter the password", action: "Unlock", note: (noun) => `This ${noun} opens with a password from the page's owner.` },
  birthdate: { heading: "Confirm your age", action: "Continue", note: (noun, age) => `You must be at least ${age} to open this ${noun}. Your date of birth is checked and not stored.` },
  sensitive: { heading: "Sensitive content", action: "Continue", note: (noun) => `This ${noun} may contain content that isn't appropriate for everyone.` },
  email: { heading: "Unlock with your email", action: "Try again", note: () => "You confirmed your email address." },
};

/**
 * A locked link: a button that asks before opening. The page never contains
 * the address; the server returns it once the answer is right
 * (features/links/unlock.ts). In the editor preview the form does nothing.
 * A locked pre-save and other locked blocks use the same dialog and take the answer with `onUnlock`.
 * An email lock asks for an email, and opens when the visitor comes back from confirming it (`UnlockReturn`).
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
  opened,
  onUnlock,
  noun = "link",
  email,
  ref,
  children,
}: {
  /** What the dialog calls the block. */
  noun?: string;
  /** With the email lock. */
  email?: EmailAsk;
  /** The button, so a pre-save can ask again once its pass has run out. */
  ref?: Ref<HTMLButtonElement>;
  /** Asked before the dialog: true when this visitor has already unlocked it and it has been opened. */
  opened?: () => boolean;
  /** For a block with more than one address (a pre-save) or none: takes the server's answer instead of following a link. */
  onUnlock?: (answer: unknown) => void;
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
  // Email lock: the pass from the confirm page was refused, and how many times the form has been closed (a fresh one each time).
  const [expired, setExpired] = useState(false);
  const [closed, setClosed] = useState(0);
  /** A link opened by email stays openable for this page view, at most as long as other unlocks. */
  const [until, setUntil] = useState(0);
  /** Email lock: the pass of a request that never got an answer, for another try. */
  const [unsent, setUnsent] = useState<string | null>(null);
  /** How many times the dialog has been closed, for an answer that comes back after that. */
  const closes = useRef(0);
  const ask = ASK[lock];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sending) void send(unsent ? { pass: unsent } : lock === "sensitive" ? {} : { answer });
  }

  async function send(proof: { answer?: string; pass?: string }) {
    if (!profileId) return;
    // What the visitor came back for is shown, or explained, in the dialog.
    const reveal = () => {
      if (proof.pass && !dialog.current?.open) dialog.current?.showModal();
    };
    // Closing the dialog while it waits is a Cancel.
    const before = dialog.current?.open ? closes.current : null;
    const cancelled = () => before !== null && before !== closes.current;
    setSending(true);
    setMessage("");
    try {
      const res = await fetch(UNLOCK_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ p: profileId, b: blockId, ...(rule === undefined ? {} : { r: rule }), ...proof }),
        credentials: "same-origin",
        cache: "no-store",
      });
      if (cancelled()) return;
      // The server couldn't answer: the pass is still good.
      if (proof.pass && res.status >= 500) throw new Error("no answer");
      if (res.ok) {
        if (onUnlock) {
          const answer: unknown = await res.json();
          dialog.current?.close();
          return onUnlock(answer);
        }
        const { url } = (await res.json()) as { url: string };
        if (lock === "email") {
          setUrl(url);
          setUntil(Date.now() + PASS_SECONDS * 1000 - PASS_MARGIN);
        }
        // A new tab opened after waiting is blocked as a pop-up, so the visitor opens it from a link.
        if (newTab) {
          setUrl(url);
          reveal();
        } else window.location.assign(url);
        return;
      }
      setUnsent(null);
      if (res.status === 403 && lock === "email") setExpired(true);
      else
        setMessage(
          res.status === 429
            ? "Too many tries. Wait a few minutes, then try again."
            : res.status === 403
              ? lock === "birthdate"
                ? `You can't open this ${noun} yet.`
                : `That ${lock} isn't right. Try again.`
              : `This ${noun} isn't available right now.`,
        );
      reveal();
    } catch {
      if (cancelled()) return;
      setUnsent(proof.pass ?? null);
      setMessage("That didn't work. Check your connection and try again.");
      reveal();
    } finally {
      setSending(false);
    }
  }

  const unlockWithPass = useEffectEvent(() => {
    const pass = takePass(blockId);
    if (pass) void send({ pass });
  });
  useEffect(() => {
    if (lock !== "email" || !profileId) return;
    unlockWithPass();
    return onPass(() => unlockWithPass());
  }, [lock, profileId, blockId]);

  return (
    <>
      <button ref={ref} type="button" className={className} onClick={() => {
        if (opened?.()) return;
        if (url && lock === "email" && Date.now() >= until) setUrl(null);
        dialog.current?.showModal();
      }} aria-haspopup="dialog">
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
          closes.current += 1;
          setAnswer("");
          setMessage("");
          setExpired(false);
          setUnsent(null);
          setClosed((n) => n + 1);
          // Only the email lock keeps the address: asking again would take another email.
          if (lock !== "email") setUrl(null);
        }}
      >
        {email && !url && !message && !unsent ? (
          <EmailUnlock key={closed} id={id} profileId={profileId} blockId={blockId} title={title} note={note} noun={noun} ask={email} expired={expired} onCancel={() => dialog.current?.close()} />
        ) : (
        <form onSubmit={submit} className="pp-unlock-form">
          <h2 id={`${id}-title`}>{ask.heading}</h2>
          <p className="pp-unlock-link">{title}</p>
          <p>{(lock !== "email" && note) || ask.note(noun, age)}</p>
          {note && lock === "birthdate" && <p>{ask.note(noun, age)}</p>}
          {lock !== "sensitive" && lock !== "email" && !url && (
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
          {!profileId && (
            <span id={`${id}-inert`} className="sr-only">
              Nothing is sent from the editor preview.
            </span>
          )}
          <div className="pp-unlock-actions">
            {/* A refused retry takes away the button that had the focus. */}
            <button ref={lock === "email" && message && !unsent ? (b) => b?.focus() : undefined} type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            {url ? (
              <a ref={(a) => a?.focus()} href={url} {...(newTab ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" } : { rel: "noopener nofollow ugc" })} onClick={() => dialog.current?.close()}>
                Open link
              </a>
            ) : lock === "email" && !unsent ? null : (
              // The form this one replaced had the focus.
              <button ref={unsent ? (b) => b?.focus() : undefined} type="submit" disabled={sending} aria-disabled={!profileId || undefined} aria-describedby={profileId ? undefined : `${id}-inert`}>
                {sending ? "Checking…" : ask.action}
              </button>
            )}
          </div>
        </form>
        )}
      </dialog>
    </>
  );
}
