"use client";

export interface TickProfile {
  id: string;
  label: string;
  handle: string;
}

/** A tick box per profile, named "profiles" for the form around it. */
export function ProfileTicks({ legend, profiles, ticked, disabled }: { legend: string; profiles: readonly TickProfile[]; ticked: readonly string[]; disabled?: boolean }) {
  return (
    <fieldset className="grid min-w-0 gap-1" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {profiles.map((p) => (
        <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 has-focus-visible:ring-2 has-focus-visible:ring-ring">
          <input type="checkbox" name="profiles" value={p.id} defaultChecked={ticked.includes(p.id)} className="size-4 shrink-0 accent-foreground outline-none" />
          <span className="grid min-w-0">
            <span className="truncate text-sm font-medium">{p.label}</span>
            <span className="truncate text-sm text-muted-foreground">/{p.handle}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export const tickedIn = (form: HTMLFormElement) => new FormData(form).getAll("profiles").map(String);
