"use client";

import { useId, useState, type FormEvent } from "react";
import { MAX_MESSAGE, MESSAGE_PATH, messageConsent, type MessageIntro } from "@/features/messaging/settings";
import { PageDialog } from "./page-share";
import { sendPress } from "./press";

/** What the form needs to know about the page. */
export interface MessagePlace {
  profileId: string;
  /** The page's display name. */
  name: string;
  image?: string;
  intro: MessageIntro;
  /** In the editor: nothing is sent. */
  inert: boolean;
}

/** The owner's welcome message and questions, as their side of a chat. */
export function ChatIntro({ image, intro }: { image?: string; intro: Pick<MessageIntro, "welcome" | "faqs"> }) {
  if (!intro.welcome && intro.faqs.length === 0) return null;
  return (
    <div className="pp-chat">
      {/* eslint-disable-next-line @next/next/no-img-element -- the page's own image, as the page shows it */}
      {image && <img src={image} alt="" referrerPolicy="no-referrer" />}
      <div>
        {intro.welcome && <p className="pp-chat-bubble">{intro.welcome}</p>}
        {intro.faqs.map((f, i) => (
          <details key={i} className="pp-chat-bubble">
            <summary>{f.question}</summary>
            <p>{f.answer}</p>
          </details>
        ))}
      </div>
    </div>
  );
}

/**
 * A button that opens the message form: at the top of the page, or a Message block (`blockId`). Every accepted message
 * gets the same answer, so the page never reveals who wrote before. The hidden `website` field is a honeypot. What was
 * typed stays while the pop-up is closed. A browser with an open conversation is offered that first.
 */
export function MessageButton({ place, blockId, label, className }: { place: MessagePlace; blockId?: string; label: string; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [hp, setHp] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error" | "busy">("idle");
  const { intro, inert } = place;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inert || state === "sending") return;
    setState("sending");
    try {
      const res = await fetch(MESSAGE_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ p: place.profileId, ...(blockId ? { b: blockId } : { c: "button" }), name: name.trim(), email: email.trim(), message: message.trim(), hp }),
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.status === 202) setMessage("");
      setState(res.status === 202 ? "done" : res.status === 429 ? "busy" : "error");
    } catch {
      setState("error");
    }
  }

  const status = {
    idle: "",
    sending: "",
    done: "Almost there: check your inbox and open the link to send your message.",
    busy: "Too many messages right now. Try again in a few minutes.",
    error: "That didn't work. Check your email address and message, and try again.",
  }[state];

  const form = (
    <form className="pp-subscribe" method="post" onSubmit={submit} aria-label={`Message ${place.name}`}>
      {state !== "done" && (
        <div className="pp-subscribe-row pp-subscribe-stack">
          <label htmlFor={`${id}-message`} className="sr-only">
            Your message
          </label>
          <textarea
            id={`${id}-message`}
            className="pp-subscribe-input pp-subscribe-note-input"
            name="message"
            required
            maxLength={MAX_MESSAGE}
            rows={4}
            placeholder="Your message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={inert}
            aria-describedby={`${id}-consent ${id}-status`}
          />
          <label htmlFor={`${id}-email`} className="sr-only">
            Email address
          </label>
          <input
            id={`${id}-email`}
            className="pp-subscribe-input"
            type="email"
            name="email"
            required
            maxLength={254}
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={inert}
            aria-describedby={`${id}-consent ${id}-status`}
          />
          <label htmlFor={`${id}-name`} className="sr-only">
            Your name (optional)
          </label>
          <input
            id={`${id}-name`}
            className="pp-subscribe-input"
            name="name"
            maxLength={100}
            autoComplete="name"
            placeholder="Your name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={inert}
          />
          <div className="pp-subscribe-hp" aria-hidden="true">
            <label htmlFor={`${id}-website`}>Website</label>
            <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} />
          </div>
          {inert && (
            <span id={`${id}-inert`} className="sr-only">
              Nothing is sent from the editor preview.
            </span>
          )}
          <button type="submit" className="pp-btn" disabled={inert || state === "sending"} aria-describedby={inert ? `${id}-inert` : undefined}>
            {state === "sending" ? "Sending…" : "Send"}
          </button>
        </div>
      )}
      {state !== "done" && (
        <p className="pp-subscribe-note" id={`${id}-consent`}>
          {messageConsent(place.name)}
        </p>
      )}
      <p className="pp-subscribe-status" id={`${id}-status`} role="status">
        {status}
      </p>
    </form>
  );

  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        onClick={() => {
          if (!inert) sendPress({ profileId: place.profileId, ...(blockId ? { blockId } : { target: "message" }) });
          setState("idle");
          setOpen(true);
        }}
      >
        {label}
      </button>
      {open && (
        <PageDialog title={`Message ${place.name}`} onClose={() => setOpen(false)}>
          <ChatIntro image={place.image} intro={intro} />
          {intro.conversation ? (
            <>
              <a className="pp-btn" href={`/auth/messages/${intro.conversation}`}>
                Continue your conversation
              </a>
              <details className="pp-chat-other">
                <summary>Write from another email address</summary>
                {form}
              </details>
            </>
          ) : (
            form
          )}
        </PageDialog>
      )}
    </>
  );
}
