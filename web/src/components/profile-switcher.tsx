"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { cn } from "cn";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { selectProfileAction } from "@/features/profiles/actions";
import { navigateWithGuard } from "@/lib/navigation-guard";

export interface SwitcherProfile {
  id: string;
  label: string;
  handle: string;
}

/** Makes another profile the active one and opens `href(id)`; the server re-checks ownership. */
export function useSwitchProfile(href: (id: string) => string) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function switchTo(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await selectProfileAction(id).catch(() => null);
      if (!result?.ok) {
        setError(result?.error ?? "Couldn't reach the server. Check your connection and try again.");
        return;
      }
      router.push(href(id));
      router.refresh();
    });
  }

  return { switchTo, pending, error };
}

/** Chooses the dashboard's active profile. */
export function ProfileSwitcher({
  profiles,
  activeId,
  triggerClassName,
  leading,
}: {
  profiles: SwitcherProfile[];
  activeId: string | null;
  /** Lets the focused editor shell meet its 40/44 px target sizes. */
  triggerClassName?: string;
  /** Shown before the name in the editor's pill, which then leaves the address to the list. */
  leading?: ReactNode;
}) {
  const { switchTo, pending, error } = useSwitchProfile((id) => `/dashboard/profiles/${id}`);

  // Asked first when the page has unsaved changes; cancelling keeps the current selection and focus.
  const trigger = useRef<HTMLButtonElement>(null);
  const onChange = (id: string) => navigateWithGuard(() => switchTo(id), trigger.current);

  return (
    <div className="flex items-center gap-2">
      <Select value={activeId ?? undefined} onValueChange={onChange} disabled={pending}>
        <SelectTrigger
          ref={trigger}
          size="sm"
          aria-label="Active profile"
          className={cn("max-w-44", triggerClassName)}
          data-testid="profile-switcher"
        >
          {leading}
          <SelectValue placeholder="Choose profile">{leading ? <span className="truncate">{profiles.find((p) => p.id === activeId)?.label}</span> : undefined}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {profiles.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.label} <span className="text-muted-foreground">/{p.handle}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
