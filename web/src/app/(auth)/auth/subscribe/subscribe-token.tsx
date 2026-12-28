"use client";

import { useEffect, useRef, useState } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { useFragmentToken } from "@/components/auth/use-fragment-token";
import { Button } from "@/components/ui/button";
import { isLocalPath, SUBSCRIBE_CONFIRM_PATH, SUBSCRIBE_REMOVE_PATH } from "@/features/audience/consent";

const COPY = {
  confirm: {
    intro: "Confirm to share your email address, and any details listed below, with the page's owner.",
    button: "Confirm subscription",
    busy: "Confirming…",
    done: "You're subscribed. To leave the list later, use the remove link in the confirmation email.",
    gone: "This link has expired or was already used. Sign up again on the profile page if you still want to join.",
  },
  remove: {
    intro: "Remove your email address from this list. The profile owner won't see it any more.",
    button: "Remove my email",
    busy: "Removing…",
    done: "Your email address was removed from this list.",
    gone: "This link was already used, the address was removed, or a newer email replaced it. If you got a newer email, use its link.",
  },
} as const;

type Preview = {
  page: string;
  name: string | null;
  phone: string | null;
  note: string | null;
  /** A sign-up made to open a locked block. `member`: already on the list. */
  unlock?: { noun: string; available: boolean; member: boolean; consent?: string };
  /** A pre-save's Get Notified. No title or date: the block is gone. `news`: the email list's wording, if that was ticked. */
  notice?: { title?: string; date?: string; news?: string; progress: Progress };
};

type Progress = "pending" | "waiting" | "finished";
const REMINDER_DONE = "This release reminder has already finished.";
const REMINDER_WAITS = "You're confirmed. You'll get one email when it's out.";

/** What the page says and offers for a release reminder. */
function noticeCopy({ title, date, news, progress }: NonNullable<Preview["notice"]>) {
  const done = REMINDER_WAITS;
  if (progress === "finished") return { intro: REMINDER_DONE, button: null, done };
  if (progress === "waiting") return { intro: REMINDER_WAITS, button: null, done };
  const about = title ? `Confirm to get one email when "${title}" is out, on ${date}.` : "Confirm to get one email when the release is out.";
  return { intro: news ? `${about} You also join the page's email list. ${news}` : about, button: news ? "Confirm both" : "Confirm", done };
}

/** The remove page for a release reminder, known by its token's shape. */
const CANCEL = {
  intro: "Delete your email address from this release reminder. If it also added you to the page's email list, you leave that too.",
  button: "Delete my email",
  busy: "Deleting…",
  done: "Your email address was deleted. You won't get a release email.",
  gone: "This link doesn't work.",
};

/** What the page says and offers for an email lock. No `button`: there is nothing to do. */
function unlockCopy({ noun, available, member, consent }: NonNullable<Preview["unlock"]>) {
  const gone = `This ${noun} isn't available any more.`;
  if (member) {
    return available
      ? { intro: `You're already on this list. Opening the ${noun} doesn't change your subscription.`, button: "Confirm and open" }
      : { intro: `${gone} Your subscription doesn't change.`, button: null };
  }
  // The stored wording, which says that this joins the list and what is shared.
  return available ? { intro: consent!, button: "Confirm and open" } : { intro: `${gone} You can still join the list. ${consent}`, button: "Join the list only" };
}

/**
 * Confirms or removes a sign-up with the token from the emailed link. It waits
 * for a click, so a mail scanner that opens the link changes nothing. The
 * confirm page first shows what confirming shares (a read-only preview), so a
 * sign-up someone else typed for this address can't be confirmed unseen.
 * For an email lock, confirming sends the visitor back to the profile.
 */
export function SubscribeToken({ action }: { action: "confirm" | "remove" }) {
  const token = useFragmentToken();
  const cancels = action === "remove" && Boolean(token?.startsWith("c."));
  const [preview, setPreview] = useState<Preview | null>(null);
  const unlock = preview?.unlock;
  const notice = preview?.notice;
  const reminder = notice || token?.startsWith("n.");
  const copy = { ...COPY[action], ...(cancels && CANCEL), ...(unlock && unlockCopy(unlock)), ...(reminder && { intro: "", gone: "This link no longer works. Ask again on the page if you still want the email." }), ...(notice && noticeCopy(notice)) };
  const title = unlock
    ? unlock.available
      ? `Open the locked ${unlock.noun}`
      : `This ${unlock.noun} isn't available`
    : reminder
      ? "Confirm your release reminder"
      : cancels
        ? "Cancel your release reminder"
        : action === "confirm"
          ? "Confirm your subscription"
          : "Remove your email";
  /** Says what happened instead of the usual result, when that depends on the answer. */
  const [outcome, setOutcome] = useState<string | null>(null);
  const [result, setResult] = useState<"done" | "gone" | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const resultRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  useEffect(() => {
    if (action !== "confirm" || !token) return;
    let live = true;
    fetch(SUBSCRIBE_CONFIRM_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, preview: true }),
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!live) return;
        if (res.status === 200) setPreview((await res.json()) as Preview);
        else if (res.status === 410) setResult("gone");
        else setPreviewFailed(true);
      })
      // Confirming stays unavailable until the details are shown.
      .catch(() => live && setPreviewFailed(true));
    return () => {
      live = false;
    };
  }, [action, token, previewAttempt]);

  async function submit() {
    if (!token) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch(action === "confirm" ? SUBSCRIBE_CONFIRM_PATH : SUBSCRIBE_REMOVE_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.status === 200) {
        const { returnTo, unopened, notice: after } = (await res.json()) as { returnTo?: unknown; unopened?: boolean; notice?: { progress: Progress | null } };
        // A full load: this page's security headers don't allow the players a profile may have. The button stays off until it's done.
        if (isLocalPath(returnTo)) return window.location.replace(returnTo);
        if (unopened) setOutcome(`You're confirmed, but we couldn't open the ${unlock?.noun ?? "block"}. Go back to the page to check.`);
        else if (after?.progress === "finished") setOutcome(cancels ? "Your email address was already deleted. Nothing more will be sent." : REMINDER_DONE);
        else if (after && !after.progress) setOutcome("Your email address was already deleted.");
        setResult("done");
      } else if (res.status === 410 || res.status === 400) setResult("gone");
      else setError("Something went wrong. Try again in a moment.");
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setPending(false);
  }

  const heading = <h1 className="mb-1 text-xl font-semibold tracking-tight">{title}</h1>;
  if (token === undefined) {
    return (
      <>
        {heading}
        <p className="text-sm text-muted-foreground" aria-busy="true">
          Checking your link…
        </p>
      </>
    );
  }
  const shown = result ?? (token === null ? "gone" : null);
  if (shown) {
    return (
      <>
        {heading}
        <p ref={resultRef} tabIndex={-1} role={shown === "gone" ? "alert" : "status"} data-testid={`subscribe-${shown}`} className="text-sm outline-none">
          {/* The block went away between the preview and the press. */}
          {shown === "done" && outcome ? outcome : shown === "done" && unlock?.available ? `This ${unlock.noun} isn't available any more.${unlock.member ? "" : ` ${copy.done}`}` : copy[shown]}
        </p>
      </>
    );
  }
  return (
    <>
    {heading}
    <div className="grid gap-4 text-sm">
      <p className="text-muted-foreground">{copy.intro}</p>
      {preview && (
        <dl className="grid gap-2 rounded-md border p-3" data-testid="subscribe-preview">
          <div>
            <dt className="text-muted-foreground">Page</dt>
            <dd className="break-all">{preview.page}</dd>
          </div>
          {[
            ["Name", preview.name],
            ["Phone", preview.phone],
            ["Note", preview.note],
          ].map(([label, value]) =>
            value ? (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="whitespace-pre-wrap break-words">{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
      )}
      {action === "confirm" && !preview && !previewFailed && (
        <p className="text-muted-foreground" aria-busy="true">
          Loading the details…
        </p>
      )}
      <FormAlert message={error ?? (previewFailed ? "Couldn't load the details to confirm. Check your connection and try again." : null)} />
      {previewFailed ? (
        <Button
          type="button"
          size="lg"
          className="h-11"
          onClick={() => {
            setPreviewFailed(false);
            setPreviewAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      ) : copy.button === null ? null : (
        <Button type="button" size="lg" className="h-11" disabled={pending || (action === "confirm" && !preview)} onClick={submit}>
          {pending ? copy.busy : copy.button}
        </Button>
      )}
    </div>
    </>
  );
}
