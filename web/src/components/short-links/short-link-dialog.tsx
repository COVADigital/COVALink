"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { TOUCH } from "@/components/admin/styles";
import { FormAlert, FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createShortLinkAction, updateShortLinkAction } from "@/features/short-links/actions";
import { MAX_LABEL, normalizeSlug, shortLinkCreateSchema, shortLinkUpdateSchema } from "@/features/short-links/slug";

export interface EditTarget {
  id: string;
  slug: string;
  url: string;
  label: string;
}

/**
 * Makes a short link, or changes an existing one's destination and label (`edit`). The ending can't change once
 * made, so shared copies keep working. Mounted only while open, so each opening starts fresh.
 */
export function ShortLinkDialog({
  profileId,
  base,
  edit,
  onOpenChange,
  onSaved,
}: {
  profileId: string;
  base: string;
  edit?: EditTarget;
  onOpenChange: (open: boolean) => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const [url, setUrl] = useState(edit?.url ?? "");
  const [slug, setSlug] = useState("");
  const [label, setLabel] = useState(edit?.label ?? "");
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = edit ? shortLinkUpdateSchema.safeParse({ url, label }) : shortLinkCreateSchema.safeParse({ url, slug, label });
    if (!parsed.success) {
      const next: Record<string, string[]> = {};
      for (const i of parsed.error.issues) (next[String(i.path[0])] ??= []).push(i.message);
      setErrors(next);
      // Focus the first field with an error, so its message is read.
      document.getElementById(`sl-${Object.keys(next)[0]}`)?.focus();
      return;
    }
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const res = await (edit
        ? updateShortLinkAction({ profileId, linkId: edit.id, input: { url, label } })
        : createShortLinkAction({ profileId, input: { url, slug, label } })
      ).catch(() => null);
      if (!res?.ok) {
        setErrors(res?.fieldErrors ?? {});
        setFormError(res?.fieldErrors ? null : (res?.error ?? "Couldn't reach the server. Check your connection and try again."));
        return;
      }
      onSaved(edit ? "Short link saved." : `Short link made: ${base}${(res.data as { slug: string }).slug}`);
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !pending && onOpenChange(open)}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4" data-testid="short-link-form">
          <DialogHeader>
            <DialogTitle>{edit ? "Edit short link" : "Shorten a link"}</DialogTitle>
            <DialogDescription>
              {edit ? (
                <>
                  {base}
                  {edit.slug} will lead to the new address at once.
                </>
              ) : (
                "Paste a long address and get a short one to share anywhere."
              )}
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />
          <FormField
            id="sl-url"
            label="Destination"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://example.com/a-long-page"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            error={errors.url?.[0]}
          />
          {!edit && (
            <FormField
                id="sl-slug"
                label="Custom ending (optional)"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={40}
                placeholder="summer-sale"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                error={errors.slug?.[0]}
                hint={`${base}${normalizeSlug(slug) || "…"}. Leave it empty for a random one.`}
              />
          )}
          <FormField
            id="sl-label"
            label="Label (optional)"
            maxLength={MAX_LABEL}
            placeholder="Instagram bio"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            error={errors.label?.[0]}
            hint="Only you see it. Name the channel you'll share it on."
          />
          <DialogFooter>
            <Button type="button" variant="outline" className={`rounded-full ${TOUCH}`} disabled={pending} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className={`rounded-full ${TOUCH}`} disabled={pending || !url.trim()}>
              {pending ? "Saving…" : edit ? "Save" : "Shorten"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
