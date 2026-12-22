"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { useFragmentToken } from "@/components/auth/use-fragment-token";
import { Button } from "@/components/ui/button";
import { MESSAGE_CONFIRM_PATH } from "@/features/messaging/settings";

type Preview = { page: string; email: string; name: string | null; message: string };

const post = (body: object) =>
  fetch(MESSAGE_CONFIRM_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", cache: "no-store" });

/**
 * Shows the message the emailed link belongs to and sends it on a click, so a mail scanner that opens the link sends
 * nothing, and nobody confirms words someone else typed for their address without seeing them.
 */
export function ConfirmMessage() {
  const token = useFragmentToken();
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<"load" | "send" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!token) return;
    let live = true;
    post({ token, preview: true })
      .then(async (res) => {
        if (!live) return;
        if (res.status === 200) setPreview((await res.json()) as Preview);
        else if (res.status === 410) setGone(true);
        else setError("load");
      })
      .catch(() => live && setError("load"));
    return () => {
      live = false;
    };
  }, [token, attempt]);

  async function send() {
    setPending(true);
    setError(null);
    try {
      const res = await post({ token });
      if (res.status === 200) return router.push(`/auth/messages/${((await res.json()) as { conversation: string }).conversation}`);
      if (res.status === 410) setGone(true);
      else setError("send");
    } catch {
      setError("send");
    }
    setPending(false);
  }

  if (gone || token === null) {
    return (
      <p role="alert" data-testid="message-gone" className="text-sm">
        This link has expired, was already used, or a newer email replaced it. If you still want to write, send your message again from the page.
      </p>
    );
  }
  return (
    <div className="grid gap-4 text-sm">
      {preview ? (
        <>
          <p className="text-muted-foreground">
            This goes to the owner of <span className="[overflow-wrap:anywhere] text-foreground">{preview.page}</span>, with your email address. They can answer you here.
          </p>
          <blockquote dir="auto" className="max-h-60 overflow-y-auto rounded-md border p-3 whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="message-preview">
            {preview.message}
          </blockquote>
          {preview.name && <p className="text-muted-foreground">Signed: {preview.name}</p>}
          <p className="text-muted-foreground">
            From: <span className="[overflow-wrap:anywhere] text-foreground" data-testid="message-from">{preview.email}</span>
          </p>
        </>
      ) : (
        error !== "load" && (
          <p className="text-muted-foreground" aria-busy="true">
            Loading your message…
          </p>
        )
      )}
      <FormAlert message={error === "load" ? "Couldn't load your message. Check your connection and try again." : error ? "Your message wasn't sent. Try again in a moment." : null} />
      {error === "load" ? (
        <Button
          type="button"
          size="lg"
          className="h-11"
          onClick={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      ) : (
        <Button type="button" size="lg" className="h-11" disabled={!preview || pending} onClick={send}>
          {pending ? "Sending…" : "Send message"}
        </Button>
      )}
    </div>
  );
}
