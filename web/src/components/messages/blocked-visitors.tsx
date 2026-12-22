"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { unblockAction } from "@/features/messaging/actions";

/** Visitors whose messages don't reach the profile. */
export function BlockedVisitors({ profileId, blocked }: { profileId: string; blocked: string[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const unblock = (email: string) =>
    startTransition(async () => {
      setError(null);
      const res = await unblockAction({ profileId, email }).catch(() => null);
      if (!res?.ok) setError(res?.error ?? "Couldn't reach the server. Check your connection and try again.");
      router.refresh();
    });
  return (
    <section aria-labelledby="blocked-heading" className="grid max-w-xl gap-3">
      <h2 id="blocked-heading" className="text-base font-medium">
        Blocked visitors
      </h2>
      <FormAlert message={error} />
      {blocked.length === 0 ? (
        <p className="text-sm text-cl-ink-2">Nobody is blocked. You can block a visitor from their conversation.</p>
      ) : (
        <ul className="grid rounded-cl-lg border border-cl-line bg-cl-surface">
          {blocked.map((email) => (
            <li key={email} className="flex min-h-14 items-center justify-between gap-3 border-b border-cl-line px-4 py-1.5 text-sm last:border-0">
              <span className="min-w-0 break-all">{email}</span>
              <Button type="button" variant="outline" className="min-h-11 shrink-0 rounded-full ed-lg:min-h-9" disabled={pending} aria-label={`Unblock ${email}`} onClick={() => unblock(email)}>
                Unblock
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
