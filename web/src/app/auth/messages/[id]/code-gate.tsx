"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { conversationPath } from "@/features/messaging/settings";

/** Asks a browser that isn't signed in to the conversation for a code, emailed to the visitor who started it. */
export function CodeGate({ id }: { id: string }) {
  const router = useRouter();
  const [asked, setAsked] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function post(body: object, onOther: string): Promise<number> {
    setPending(true);
    setError(null);
    const status = await fetch(conversationPath(id), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    }).then(
      (r) => r.status,
      () => 0,
    );
    setPending(false);
    if (status === 200) router.refresh();
    else if (status === 429) setError("Too many tries from here. Wait an hour, then try again.");
    else if (status === 503) setError("Messages can't be sent from this server right now.");
    else if (status !== 202) setError(status === 0 ? "Couldn't reach the server. Check your connection and try again." : onOther);
    return status;
  }
  const ask = async () => {
    if ((await post({ do: "code" }, "That didn't work. Try again in a moment.")) === 202) {
      setAsked(true);
      setCode("");
    }
  };
  const verify = (e: FormEvent) => {
    e.preventDefault();
    void post({ do: "verify", code }, "That code isn't right or has expired. Check the newest email, or ask for a new code.");
  };

  return (
    <div className="m-auto grid w-full max-w-sm gap-4 rounded-cl-lg border border-cl-line bg-cl-surface p-6 text-sm sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight">Open your conversation</h1>
      {asked ? (
        <form onSubmit={verify} className="grid gap-4">
          <p role="status" className="text-cl-ink-2">
            If this conversation is still open, we emailed a 6-digit code to the address you wrote from. It works for 15 minutes, in this browser.
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor="code">Code</Label>
            <Input
              id="code"
              className="h-11 text-lg tracking-widest"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              aria-invalid={error ? true : undefined}
            />
          </div>
          <FormAlert message={error} />
          <Button type="submit" size="lg" className="h-11" disabled={pending || code.length !== 6}>
            {pending ? "Checking…" : "Open conversation"}
          </Button>
          <Button type="button" variant="ghost" className="h-11" disabled={pending} onClick={ask}>
            Send a new code
          </Button>
          <p className="text-xs text-cl-ink-2">You can get three codes an hour.</p>
        </form>
      ) : (
        <>
          <p className="text-cl-ink-2">To keep it private, we email a code to the address you wrote from. You need it once per browser.</p>
          <FormAlert message={error} />
          <Button type="button" size="lg" className="h-11" disabled={pending} onClick={ask}>
            {pending ? "Sending…" : "Email me a code"}
          </Button>
        </>
      )}
    </div>
  );
}
