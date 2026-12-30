"use client";

import { Check, ChevronRight, ImageIcon } from "lucide-react";
import Link from "next/link";
import { useContext, useState } from "react";
import { AudienceContext, SubscribeNotes, type BlockEditorProps } from "@/components/editor/block-editors";
import { ImageDialog, SocialDialog } from "@/components/editor/content/profile-summary";
import { ChoiceGroup, PANEL_ROW } from "@/components/editor/design/choice-tiles";
import { SwitchRow } from "@/components/editor/design/fields";
import { Label } from "@/components/ui/label";
import { CONTROL, ImageRow, TextRow } from "@/components/editor/header/header-panel";
import type { BlockListState } from "@/components/editor/use-block-list";
import type { ViewDocument } from "@/components/profile/profile-view";
import { countWords, MAX_ABOUT_WORDS, strengthOf, type StrengthStep, type Subject } from "@/features/profiles/discoverability";
import { pageSummary } from "@/features/profiles/metadata";
import { UNREADABLE_ACCESS, type AccessForm } from "@/features/profiles/page-access";

const CARD = "grid min-w-0 gap-5 rounded-cl-lg border border-cl-line bg-cl-surface p-4 ed-md:p-5";

const STEPS: Record<StrengthStep, string> = {
  picture: "Add a profile picture",
  bio: "Add a short bio",
  about: "Write your About text",
  social: "Add a social account",
  links: "Add at least 3 links",
};
const LEVELS = {
  Low: { bars: 1, pill: "bg-cl-danger-wash text-cl-danger", bar: "bg-cl-danger" },
  Medium: { bars: 2, pill: "bg-cl-warn-wash text-cl-warn", bar: "bg-cl-warn" },
  Good: { bars: 3, pill: "bg-cl-ok-wash text-cl-ok", bar: "bg-cl-ok" },
};

/** Analytics: tags on the links that leave the page, for the owner's own analytics. */
export function AnalyticsSettings({ utmTags, onUtmTags }: { utmTags: boolean; onUtmTags: (on: boolean) => void }) {
  return (
    <section aria-labelledby="analytics-heading" className="grid min-w-0 gap-3">
      <h3 id="analytics-heading" className="text-base font-semibold">
        Analytics
      </h3>
      <div className={CARD}>
        <SwitchRow id="settings-utm-tags" label="UTM parameters" hint="Google Analytics shows visits from your links as social traffic." checked={utmTags} onChange={onUtmTags} />
      </div>
    </section>
  );
}

/** Communication: the same Subscribe switch as in Header, and the ways to the settings that aren't part of the page. */
export function CommunicationSettings({ subscribeButton, onSubscribeButton }: { subscribeButton: boolean; onSubscribeButton: (on: boolean) => void }) {
  const { messagesAllowed, messagesHref, subscriberEmailsHref } = useContext(AudienceContext);
  const links = [{ href: subscriberEmailsHref, label: "New subscriber emails" }, ...(messagesAllowed ? [{ href: messagesHref, label: "Configure messages" }] : [])];
  return (
    <section aria-labelledby="communication-heading" className="grid min-w-0 gap-3">
      <h3 id="communication-heading" className="text-base font-semibold">
        Communication
      </h3>
      <div className={CARD}>
        <SwitchRow id="settings-subscribe-button" label="Subscribe button" hint="People confirm by email." checked={subscribeButton} onChange={onSubscribeButton} />
        {subscribeButton && <SubscribeNotes />}
        <div className="border-t border-cl-line pt-3">
          {links.map(({ href, label }) => (
            <Link key={label} href={href} className="flex min-h-11 items-center justify-between gap-4 rounded-lg text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
              {label}
              <ChevronRight className="size-4 text-cl-ink-2" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Visibility and access: a warning and a lock in front of the whole page. Fields of the header form, like the rest of Settings. */
export function AccessSettings({ value, errors, onChange }: { value: AccessForm; errors: { secret?: string; message?: string }; onChange: (next: Partial<AccessForm>) => void }) {
  const { warning, lock, secret, message, unreadable } = value;
  const code = lock === "code";
  const field = (id: string, note: string, error?: string) => ({
    id,
    form: "header-form",
    "aria-invalid": error ? (true as const) : undefined,
    "data-problem": error ? "" : undefined,
    "aria-describedby": error ? `${id}-error ${id}-${note}` : `${id}-${note}`,
  });
  return (
    <section id="page-access" aria-labelledby="access-heading" className="grid min-w-0 gap-3">
      <h3 id="access-heading" className="text-base font-semibold">
        Visibility and access
      </h3>
      <div className={CARD}>
        {unreadable && (
          <div role="alert" className="grid justify-items-start gap-2 text-sm">
            <p className="text-cl-danger">{UNREADABLE_ACCESS}</p>
            <button type="button" data-problem="" onClick={() => onChange({})} className="min-h-11 rounded-full border border-cl-line-strong px-4 font-medium outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
              Remove it
            </button>
          </div>
        )}
        <SwitchRow id="page-warning" label="Sensitive content warning" checked={warning !== ""} onChange={(on) => onChange({ warning: on ? "sensitive" : "" })} />
        {warning && (
          <ChoiceGroup
            legend="Label"
            name="page-warning-label"
            variant="pills"
            className="grid-cols-2"
            testId="page-warning-label"
            value={warning}
            choices={[
              { value: "18", label: "18+" },
              { value: "21", label: "21+" },
              { value: "25", label: "25+" },
              { value: "sensitive", label: "Sensitive content" },
            ]}
            onChange={(next) => onChange({ warning: next })}
          />
        )}
        <div className="grid gap-5 border-t border-cl-line pt-5">
          <SwitchRow id="page-lock" label="Lock your page" checked={lock !== ""} onChange={(on) => onChange({ lock: on ? "code" : "", secret: "" })} />
          {lock && (
            <>
              <ChoiceGroup
                legend="Visitors enter"
                name="page-lock-kind"
                variant="pills"
                className="grid-cols-2"
                testId="page-lock-kind"
                value={lock}
                choices={[
                  { value: "code", label: "A code" },
                  { value: "password", label: "A password" },
                ]}
                onChange={(next) => onChange({ lock: next, secret: "" })}
              />
              <div className={`${PANEL_ROW} items-start!`}>
                <Label htmlFor="page-secret" className="ed-md:pt-3.5">
                  {code ? "Code" : "Password"}
                </Label>
                <div className="grid min-w-0 gap-1.5">
                  <input
                    {...field("page-secret", "hint", errors.secret)}
                    value={secret}
                    inputMode={code ? "numeric" : undefined}
                    maxLength={code ? 8 : 64}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => onChange({ secret: e.target.value })}
                    className={`${CONTROL} h-11.5`}
                  />
                  {errors.secret && (
                    <p id="page-secret-error" className="px-1 text-xs text-cl-danger">
                      {errors.secret}
                    </p>
                  )}
                  <p id="page-secret-hint" className="px-1 text-xs text-cl-ink-2">
                    {code ? "8 digits are much harder to guess than 6." : "At least 8 characters, and not one you use elsewhere."}
                  </p>
                </div>
              </div>
              <TextRow id="page-message" label="Message (optional)" used={message.length} limit={200} error={errors.message}>
                <textarea {...field("page-message", "count", errors.message)} rows={3} value={message} onChange={(e) => onChange({ message: e.target.value })} className={`${CONTROL} resize-y py-3`} />
              </TextRow>
            </>
          )}
        </div>
        {(warning || lock) && <p className="text-xs text-cl-ink-2">Takes effect when you publish. Search engines won&apos;t list this page.</p>}
      </div>
    </section>
  );
}

/**
 * Discoverability: how the page appears in search and when it is shared, the text about its owner, and what is left
 * to do to be found. Everything is a field of the header form, so it saves and publishes with the page. The two
 * examples use the page's own metadata, so they can't promise something else.
 */
export function DiscoverabilitySettings({
  closed,
  page,
  now,
  address,
  inputs,
  errors,
  onHidden,
  onShowAbout,
  onSubject,
  onShareImage,
  list,
  media,
  disabled,
  onStep,
}: {
  /** A lock or warning is on: search engines never list the page, and a shared link shows only its name. */
  closed: boolean;
  /** The page as the preview shows it. */
  page: ViewDocument;
  now: number;
  address: { origin: string; handle: string; siteName: string };
  /** The form's bindings of the text fields. */
  inputs: { title: object; description: object; about: object };
  errors: { title?: string; description?: string; about?: string; shareImage?: string };
  onHidden: (hidden: boolean) => void;
  onShowAbout: (show: boolean) => void;
  onSubject: (subject: Subject) => void;
  /** An uploaded picture, or "" for none. */
  onShareImage: (url: string) => void;
  list: BlockListState;
  media: NonNullable<BlockEditorProps["media"]>;
  disabled: boolean;
  /** Opens the part of the editor where a step is done (those outside Settings). */
  onStep: (step: "picture" | "bio" | "links") => void;
}) {
  const [open, setOpen] = useState<"picture" | "social" | null>(null);
  const { seo, about = "", aboutAccount, subject, shareImage } = page.settings;
  const { steps, level } = strengthOf(page, now);
  const summary = closed ? { title: page.header.displayName, description: "", image: undefined, large: false } : pageSummary(page, address.siteName);
  const hidden = seo.noindex || closed;
  const host = new URL(address.origin).host;
  const look = LEVELS[level];

  function start(step: StrengthStep) {
    if (step === "social") setOpen("social");
    // Written but switched off: the switch is what is missing.
    else if (step === "about") document.getElementById(about.trim() && !aboutAccount ? "about-account" : "about")?.focus();
    else onStep(step);
  }

  function closeSocial() {
    setOpen(null);
    // Once an icon is added, the step that opened the dialog is no longer a button to go back to.
    requestAnimationFrame(() => {
      if (!document.getElementById("strength-social")) document.getElementById("strength-heading")?.focus();
    });
  }

  const field = (id: string, error?: string) => ({
    id,
    form: "header-form",
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": `${error ? `${id}-error ` : ""}${id}-count`,
  });

  return (
    <section aria-labelledby="search-heading" className="grid min-w-0 gap-3">
      <h3 id="search-heading" className="text-base font-semibold">
        Discoverability
      </h3>
      <div className={CARD}>
        <SwitchRow id="noindex" label="Hide from search engines" checked={seo.noindex} onChange={onHidden} />

        <div className="grid gap-5 border-t border-cl-line pt-5">
          <TextRow id="seoTitle" label="Page title (optional)" used={(seo.title ?? "").length} limit={70} error={errors.title}>
            <input {...field("seoTitle", errors.title)} autoComplete="off" className={`${CONTROL} h-11.5`} {...inputs.title} />
          </TextRow>
          <TextRow id="seoDescription" label="Description (optional)" used={(seo.description ?? "").length} limit={160} error={errors.description}>
            <textarea {...field("seoDescription", errors.description)} rows={3} className={`${CONTROL} resize-y py-3`} {...inputs.description} />
          </TextRow>
          <ImageRow
            id="share-image"
            label="Share picture"
            hint={shareImage ? undefined : "Without one, links show your profile picture."}
            url={shareImage ?? null}
            error={errors.shareImage}
            onOpen={() => setOpen("picture")}
          />
          <div className="grid min-w-0 gap-4 rounded-2xl bg-cl-inset p-4">
            {!hidden && (
              <figure className="grid min-w-0 gap-1.5" data-testid="search-example">
                <figcaption className="text-xs font-medium text-cl-ink-2">In search results</figcaption>
                <div className="grid w-full max-w-md min-w-0 gap-0.5 rounded-xl bg-cl-surface p-3.5">
                  <p className="truncate text-xs text-cl-ink-2">
                    {host} › {address.handle}
                  </p>
                  <p className="truncate text-base text-cl-accent">{summary.title}</p>
                  <p className="line-clamp-2 text-sm wrap-anywhere text-cl-ink-2">{summary.description}</p>
                </div>
              </figure>
            )}
            <figure className="grid min-w-0 gap-1.5" data-testid="share-example">
              <figcaption className="text-xs font-medium text-cl-ink-2">When shared</figcaption>
              <div className={`w-full max-w-md min-w-0 overflow-hidden rounded-xl bg-cl-surface ${summary.large ? "grid" : "flex"}`}>
                <div className={`grid shrink-0 place-items-center bg-cl-line text-cl-ink-2 ${summary.large ? "aspect-[1.91]" : "size-20"}`}>
                  {summary.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- the owner's own image, as a link preview shows it
                    <img src={summary.image} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
                  ) : (
                    <ImageIcon className="size-5" aria-hidden="true" />
                  )}
                </div>
                <div className="grid min-w-0 flex-1 content-center gap-0.5 p-3">
                  <p className="truncate text-xs text-cl-ink-2">{host}</p>
                  <p className="truncate text-sm font-medium">{summary.title}</p>
                  <p className="truncate text-xs text-cl-ink-2">{summary.description}</p>
                </div>
              </div>
            </figure>
          </div>
        </div>

        <div className="grid gap-5 border-t border-cl-line pt-5">
          <TextRow id="about" label="About this account" used={countWords(about)} limit={MAX_ABOUT_WORDS} unit="words" error={errors.about}>
            <textarea {...field("about", errors.about)} rows={5} className={`${CONTROL} min-h-27.5 resize-y py-3`} {...inputs.about} />
          </TextRow>
          <SwitchRow id="about-account" label="Show About this account" hint="A pop-up in your page's footer." checked={aboutAccount} onChange={onShowAbout} />
          <ChoiceGroup
            legend="This page is about"
            name="page-subject"
            variant="pills"
            className="grid-cols-2"
            testId="page-subject"
            value={subject}
            choices={[
              { value: "person", label: "A person" },
              { value: "business", label: "A business" },
            ]}
            onChange={onSubject}
          />
        </div>

        <div className="grid gap-3 border-t border-cl-line pt-5" data-testid="strength">
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            <h4 id="strength-heading" tabIndex={-1} className="rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
              Discoverability strength
            </h4>
            {!hidden && (
              <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${look.pill}`} data-testid="strength-level">
                {level}
              </span>
            )}
          </div>
          {hidden ? (
            <p className="text-sm text-cl-ink-2">This page is hidden from search engines.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2" aria-hidden="true">
              {[1, 2, 3].map((n) => (
                <span key={n} className={`h-2 rounded-full ${n <= look.bars ? look.bar : "bg-cl-line"}`} />
              ))}
            </div>
          )}
          <ul className="grid gap-2 text-sm">
            {steps.map(({ id, done }) => (
              <li key={id}>
                {done ? (
                  <p className="flex min-h-11 items-center gap-3 px-3.5 text-cl-ink-2">
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-cl-ok text-cl-surface" aria-hidden="true">
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                    <span className="line-through">{STEPS[id]}</span>
                    <span className="sr-only">Done</span>
                  </p>
                ) : (
                  <button
                    type="button"
                    id={`strength-${id}`}
                    disabled={disabled}
                    onClick={() => start(id)}
                    className="flex min-h-13 w-full items-center gap-3 rounded-2xl border border-cl-line px-3.5 text-left font-medium outline-none hover:border-cl-line-strong focus-visible:ring-2 focus-visible:ring-cl-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="size-5 shrink-0 rounded-full border-2 border-cl-line-strong" aria-hidden="true" />
                    <span className="flex-1">{STEPS[id]}</span>
                    <ChevronRight className="size-4 text-cl-ink-2" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {open === "picture" && (
        <ImageDialog
          title="Share picture"
          id="share-picture"
          kind="background"
          value={shareImage ?? ""}
          error={errors.shareImage}
          onChange={onShareImage}
          media={media}
          disabled={disabled}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "social" && <SocialDialog list={list} onClose={closeSocial} />}
    </section>
  );
}
