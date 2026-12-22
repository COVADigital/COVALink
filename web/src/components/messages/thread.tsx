"use client";

import { SendHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { MAX_MESSAGE } from "@/features/messaging/settings";

export interface ThreadMessage {
  id: string;
  sender: "visitor" | "owner";
  body: string;
  createdAt: Date;
}

const never = () => () => {};
const FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/** In the reader's own time zone; UTC until the browser takes over, so both render the same first. */
export function LocalTime({ at, className }: { at: Date; className?: string }) {
  const text = useSyncExternalStore(
    never,
    () => new Intl.DateTimeFormat("en-US", FORMAT).format(at),
    () => `${new Intl.DateTimeFormat("en-US", { ...FORMAT, timeZone: "UTC" }).format(at)} UTC`,
  );
  return (
    <time dateTime={at.toISOString()} className={className}>
      {text}
    </time>
  );
}

/** The messages, oldest first and scrolled to the newest. Plain text only: addresses in a message aren't links. */
export function Thread({ messages, me, them }: { messages: ThreadMessage[]; me: ThreadMessage["sender"]; them: string }) {
  const box = useRef<HTMLDivElement>(null);
  /** Off while someone reads further up, so a new message doesn't take them away from there. */
  const follow = useRef(true);
  const last = messages.at(-1);
  const mineLast = last?.sender === me;
  useEffect(() => {
    if (box.current && (follow.current || mineLast)) box.current.scrollTop = box.current.scrollHeight;
  }, [last?.id, mineLast]);
  return (
    <div
      ref={box}
      onScroll={(e) => {
        const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-4 py-5 [scrollbar-width:thin] sm:px-6"
      tabIndex={0}
      role="log"
      aria-label={`Conversation with ${them}`}
    >
      <ol className="grid gap-3">
        {messages.map((m) => {
          const mine = m.sender === me;
          return (
            <li key={m.id} className={`grid max-w-[85%] gap-1 sm:max-w-md ${mine ? "ml-auto justify-items-end" : "justify-items-start"}`}>
              <span className="sr-only">{mine ? "You" : them}:</span>
              <p dir="auto" className={`rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap [overflow-wrap:anywhere] ${mine ? "bg-cl-ink text-cl-surface" : "bg-cl-inset text-cl-ink"}`}>
                {m.body}
              </p>
              <LocalTime at={m.createdAt} className="px-1 text-xs text-cl-ink-2" />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The box to write in. `send` answers with what went wrong, or null; the text is cleared only once it was sent. */
export function Composer({ send, label }: { send: (text: string) => Promise<string | null>; label: string }) {
  const id = useId();
  const router = useRouter();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending || !text.trim()) return;
    setSending(true);
    setError(null);
    const problem = await send(text).catch(() => "Couldn't reach the server. Check your connection and try again.");
    setSending(false);
    if (problem) return setError(problem);
    setText("");
    router.refresh();
  }
  return (
    <form onSubmit={submit} className="border-t border-cl-line p-3 sm:p-4">
      <div className="flex items-end gap-2 rounded-3xl bg-cl-inset p-1.5 pl-4 has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-cl-accent">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <textarea
          id={id}
          rows={1}
          maxLength={MAX_MESSAGE}
          placeholder={label}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent py-3 text-base outline-none placeholder:text-cl-ink-2 sm:text-sm"
        />
        <Button type="submit" size="icon" className="size-11 shrink-0 rounded-full" disabled={sending || !text.trim()} aria-label={sending ? "Sending" : "Send"}>
          <SendHorizontal aria-hidden="true" />
        </Button>
      </div>
      <p id={`${id}-error`} role="alert" className="px-2 text-sm text-cl-danger empty:hidden">
        {error}
      </p>
    </form>
  );
}

/** For an inbox with no conversation open. */
export function KeepFresh() {
  useConversation(null, async () => true);
  return null;
}

/**
 * Looks for new messages while the page is in front, and reports how many were shown (`seen`) once each time; when
 * that fails, again with the next look.
 */
export function useConversation(total: number | null, seen: (total: number) => Promise<boolean>) {
  const router = useRouter();
  const report = useRef(seen);
  const reported = useRef<number | null>(null);
  useEffect(() => {
    report.current = seen;
  });
  useEffect(() => {
    const look = () => {
      if (total === null || reported.current === total || document.visibilityState !== "visible") return;
      reported.current = total;
      void report.current(total).catch(() => false).then((ok) => {
        if (ok) router.refresh();
        else reported.current = null;
      });
    };
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      look();
      router.refresh();
    };
    look();
    // shortcut: asks every 20 seconds; use server-sent events if conversations need to feel instant.
    const timer = setInterval(refresh, 20_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [total, router]);
}
