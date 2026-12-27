"use client";

import { useRef, useState, useTransition } from "react";
import { ProfileTicks, tickedIn, type TickProfile } from "@/components/account/profile-ticks";
import { FormAlert } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { answerAppRequestAction } from "@/features/connected-apps/actions";

/** Allow or cancel. Either answer leads back to the app, in the address the server returns. */
export function ConnectForm({ profiles, ticked }: { profiles: TickProfile[]; ticked: string[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [pending, startTransition] = useTransition();

  function answer(accept: boolean) {
    setError(null);
    const chosen = accept ? tickedIn(formRef.current!) : [];
    if (accept && !chosen.length) return setError("Tick at least one profile.");
    startTransition(async () => {
      try {
        const res = await answerAppRequestAction({ accept, profiles: chosen, query: window.location.search.slice(1) });
        if (!res.ok) return setError(res.error);
        setLeft(true);
        window.location.assign(res.data);
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  if (left) {
    return (
      <p role="status" className="text-sm">
        Done. Go back to your app. You can close this page.
      </p>
    );
  }
  return (
    <form
      ref={formRef}
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        answer(true);
      }}
    >
      <ProfileTicks legend="Profiles it can read" profiles={profiles} ticked={ticked} disabled={pending} />
      <FormAlert message={error} />
      <Button type="submit" size="lg" className="h-11 sm:h-10" disabled={pending}>
        {pending ? "One moment…" : "Allow"}
      </Button>
      <Button type="button" variant="outline" size="lg" className="h-11 sm:h-10" disabled={pending} onClick={() => answer(false)}>
        Cancel
      </Button>
    </form>
  );
}
