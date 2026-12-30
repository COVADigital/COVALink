"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { Switch } from "@/components/ui/switch";
import { saveSubscriberEmailsAction } from "@/features/audience/actions";

/** The owner's own switch for emails about new subscribers. Saves at once, and goes back when that fails. */
export function SubscriberEmails({ profileId, saved }: { profileId: string; saved: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(saved);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(next: boolean) {
    // Not `disabled` while saving: that would take the keyboard focus away.
    if (pending) return;
    setOn(next);
    setStatus("");
    setError(null);
    startTransition(async () => {
      const res = await saveSubscriberEmailsAction({ profileId, on: next }).catch(() => null);
      if (!res?.ok) {
        setOn(!next);
        setError(res?.error ?? "Couldn't reach the server. Check your connection and try again.");
        return;
      }
      setStatus(next ? "Emails about new subscribers are on." : "Emails about new subscribers are off.");
      router.refresh();
    });
  }

  return (
    <div id="subscriber-emails" className="grid scroll-mt-18 gap-3 rounded-3xl border border-cl-line bg-cl-surface p-4">
      <div className="flex min-h-11 items-center justify-between gap-4">
        <div className="grid gap-0.5 text-sm">
          <label htmlFor="subscriber-emails-switch" className="font-medium">
            Email me about new subscribers
          </label>
          <p id="subscriber-emails-hint" className="text-cl-ink-2">
            At most one email a day for this page.
          </p>
        </div>
        <Switch id="subscriber-emails-switch" checked={on} aria-busy={pending} aria-describedby="subscriber-emails-hint" onCheckedChange={save} />
      </div>
      <FormAlert message={error} />
      <p role="status" className="sr-only">
        {status}
      </p>
    </div>
  );
}
