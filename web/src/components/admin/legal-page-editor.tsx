"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { DESTRUCTIVE_OUTLINE, TOUCH } from "@/components/admin/styles";
import { LegalText } from "@/components/legal/legal-text";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { publishLegalPageAction, resetLegalPageAction, saveLegalPageAction, unpublishLegalPageAction } from "@/features/admin/actions";
import { MAX_LEGAL_BODY, type LegalPage } from "@/features/legal/model";
import type { ActionResult } from "@/lib/errors";

/**
 * One site page: text area with a counter, Preview, Save, Publish or Unpublish, and Reset to template (confirmed).
 * Publish saves unsaved edits first, so what goes live is what is on screen. The server checks the capability on each action.
 */
export function LegalPageEditor({ page, title, initialBody, published, updatedAt }: { page: LegalPage; title: string; initialBody: string; published: boolean; updatedAt: string | null }) {
  const router = useRouter();
  const [body, setBody] = useState(initialBody);
  // The server's text changed (saved or reset): show it. The message stays, so the component isn't remounted.
  const [seen, setSeen] = useState(initialBody);
  if (seen !== initialBody) {
    setSeen(initialBody);
    setBody(initialBody);
  }
  const [preview, setPreview] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const statusRef = useRef<HTMLParagraphElement>(null);
  const resetRef = useRef<HTMLButtonElement>(null);
  const completedRef = useRef(false);
  const dirty = body !== initialBody;
  const tooLong = body.length > MAX_LEGAL_BODY;

  const finish = (result: ActionResult<unknown>, ok: string) => {
    setMessage(result.ok ? { tone: "ok", text: ok } : { tone: "error", text: result.error });
    if (result.ok) router.refresh();
    requestAnimationFrame(() => statusRef.current?.focus());
    return result.ok;
  };

  const run = (task: () => Promise<boolean>) => {
    setMessage(null);
    startTransition(async () => {
      completedRef.current = true;
      await task();
      setResetting(false);
    });
  };

  const save = () => run(async () => finish(await saveLegalPageAction({ page, body }), `${title} saved.`));
  const publish = () =>
    run(async () => {
      if (dirty) {
        const saved = await saveLegalPageAction({ page, body });
        if (!saved.ok) return finish(saved, "");
      }
      return finish(await publishLegalPageAction({ page }), `${title} is published.`);
    });
  const unpublish = () => run(async () => finish(await unpublishLegalPageAction({ page }), `${title} is no longer published.`));
  const reset = () =>
    run(async () => {
      const done = finish(await resetLegalPageAction({ page }), `${title} was reset to the template and is not published.`);
      if (done) setBody(initialBody); // when the stored text already equals the template, drop unsaved edits
      return done;
    });

  return (
    <div className="grid gap-4" data-testid="legal-editor">
      <p className="text-sm text-muted-foreground">
        Write <code># Heading</code>, <code>## Subheading</code>, <code>- List item</code> and <code>[text](https://…)</code> links. A blank line starts a new paragraph.
        Everything else is shown as typed.
      </p>
      <p className="text-sm text-muted-foreground">Templates aren&apos;t legal advice. Review the text before you publish.</p>
      <p className="text-sm">
        {published ? "Published" : "Not published"}
        {updatedAt ? ` · last saved ${updatedAt.slice(0, 10)}` : " · not edited yet"}
        {published && (
          <>
            {" · "}
            <Link href={`/legal/${page}`} className="underline underline-offset-4" target="_blank" rel="noopener noreferrer">
              View the public page
            </Link>
          </>
        )}
      </p>
      <div className="grid gap-1">
        <label htmlFor="legal-body" className="text-sm font-medium">
          {title} text
        </label>
        <textarea
          id="legal-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={pending}
          rows={20}
          aria-describedby="legal-count"
          aria-invalid={tooLong || undefined}
          className="w-full rounded-md border bg-background p-3 font-mono text-sm disabled:opacity-60"
        />
        <p id="legal-count" className={`text-xs ${tooLong ? "text-destructive" : "text-muted-foreground"}`}>
          {body.length.toLocaleString("en")} of {MAX_LEGAL_BODY.toLocaleString("en")} characters
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className={TOUCH} aria-pressed={preview} onClick={() => setPreview((v) => !v)}>
          {preview ? "Hide preview" : "Preview"}
        </Button>
        <Button type="button" className={TOUCH} disabled={pending || !dirty || tooLong} onClick={save}>
          {pending ? "Working…" : "Save"}
        </Button>
        {published ? (
          <Button type="button" variant="outline" className={TOUCH} disabled={pending} onClick={unpublish}>
            Unpublish
          </Button>
        ) : (
          <Button type="button" variant="outline" className={TOUCH} disabled={pending || tooLong || !body.trim()} onClick={publish}>
            Publish
          </Button>
        )}
        <Button
          ref={resetRef}
          type="button"
          variant="outline"
          className={`${TOUCH} ${DESTRUCTIVE_OUTLINE}`}
          disabled={pending}
          onClick={() => {
            completedRef.current = false;
            setResetting(true);
          }}
        >
          Reset to template
        </Button>
      </div>
      <p ref={statusRef} tabIndex={-1} role="status" aria-live="polite" className={message ? (message.tone === "error" ? "text-sm text-destructive outline-none" : "text-sm outline-none") : "sr-only"}>
        {message?.text}
      </p>
      {preview && (
        <section aria-label="Preview" className="rounded-xl border bg-card p-5" data-testid="legal-preview">
          <h2 className="text-2xl font-semibold">{title}</h2>
          <LegalText text={body} className="text-sm" />
        </section>
      )}
      <AlertDialog open={resetting} onOpenChange={(open) => !open && !pending && setResetting(false)}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            (completedRef.current ? statusRef.current : resetRef.current)?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Reset {title} to the template?</AlertDialogTitle>
            <AlertDialogDescription>
              Your text is replaced by the template filled from the current settings, and the page is unpublished until you publish it again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className={TOUCH} disabled={pending}>
              Cancel
            </AlertDialogCancel>
            <Button variant="outline" className={`${TOUCH} ${DESTRUCTIVE_OUTLINE}`} disabled={pending} onClick={reset}>
              {pending ? "Resetting…" : "Reset to template"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
