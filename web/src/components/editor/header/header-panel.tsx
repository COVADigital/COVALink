"use client";

import { ChevronDown, ImageIcon, Info, Pencil, Plus, Type } from "lucide-react";
import Link from "next/link";
import { useContext, useRef, useState, type ReactNode } from "react";
import type { AppearanceList } from "@/components/editor/appearance-editor";
import { AudienceContext, SubscribeNotes, type BlockEditorProps } from "@/components/editor/block-editors";
import { ImageDialog, type HeaderFields } from "@/components/editor/content/profile-summary";
import { clickText } from "@/components/editor/content/types";
import { EditorDialog, PILL_INK, PILL_LINE } from "@/components/editor/content/ui";
import { ChoiceGroup, PANEL_ROW } from "@/components/editor/design/choice-tiles";
import { SwitchRow, ThemeColor, themeFieldId } from "@/components/editor/design/fields";
import { ProfileView, type ViewDocument } from "@/components/profile/profile-view";
import { Label } from "@/components/ui/label";
import { stillUrl } from "@/features/media/layout.mjs";
import { FONT_LABELS, FONT_STACKS } from "@/features/themes/css";
import { headerOf, largeImage, withHeader, type ThemeHeader } from "@/features/themes/header";
import { mainColor } from "@/features/themes/hsv";
import { matchThemeToBackground } from "@/features/themes/match";
import { DISPLAY_FONT_IDS, HEADER_LAYOUTS, HEADER_SHAPES, TEXT_FONT_IDS, type FontId, type ThemeInput } from "@/features/themes/schema";
import { canonicalTheme } from "@/features/themes/theme";
import { isMediaUrl, parseImageSrc } from "@/lib/validation/media";
import { LayoutArt, ShapeArt } from "./layout-art";

const LAYOUT_LABELS = { classic: "Classic", hero: "Hero", banner: "Banner", cutout: "Cutout", shape: "Shape" } as const;
const SHAPE_LABELS = { loop: "Loop", flower: "Flower", oval: "Oval", rounded: "Rounded", burst: "Burst" } as const;

/** A photo smaller than this can look blurry across the top of a page. */
const SHARP = 1080;

const CONTROL =
  "w-full min-w-0 rounded-2xl border border-cl-line-strong bg-cl-surface px-4 text-sm outline-none focus-visible:border-cl-accent focus-visible:ring-2 focus-visible:ring-cl-accent/40 aria-invalid:border-cl-danger max-ed-lg:text-base";

const ErrorText = ({ id, children }: { id: string; children: ReactNode }) => (
  <p id={id} className="text-xs text-cl-danger">
    {children}
  </p>
);

/** A text field of the page: its name at the left, the field with a running count at the right. */
function TextRow({ id, label, used, limit, error, children }: { id: string; label: string; used: number; limit: number; error?: string; children: ReactNode }) {
  return (
    <div className={`${PANEL_ROW} items-start!`}>
      <Label htmlFor={id} className="ed-md:pt-3.5">
        {label}
      </Label>
      <div className="grid min-w-0 gap-1.5">
        {children}
        <div className="flex gap-3 px-1">
          {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
          <p id={`${id}-count`} className={`ml-auto text-xs tabular-nums ${used > limit ? "text-cl-danger" : "text-cl-ink-2"}`}>
            <span className="sr-only">Characters used: </span>
            {used}/{limit}
          </p>
        </div>
      </div>
    </div>
  );
}

/** An image of the header: its name, and the image itself as the button that changes it. */
function ImageRow({ id, label, hint, url, error, onOpen }: { id: string; label: string; hint?: string; url: string | null; error?: string; onOpen: () => void }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <div className="grid">
          <span className="text-sm font-medium">{label}</span>
          {hint && (
            <span id={`${id}-hint`} className="text-xs text-cl-ink-2">
              {hint}
            </span>
          )}
        </div>
        <button
          type="button"
          id={id}
          aria-label={`${url ? "Change" : "Add"} ${label.toLowerCase()}`}
          aria-describedby={[error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined}
          onClick={onOpen}
          className={`relative grid size-13.5 shrink-0 place-items-center overflow-hidden rounded-2xl bg-cl-inset text-cl-ink-2 outline-none hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2 focus-visible:ring-offset-cl-surface ${error ? "border-2 border-cl-danger" : ""}`}
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- the owner's chosen image, as the preview shows it
            <img src={stillUrl(url)} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-4.5" aria-hidden="true" />
          )}
          <span className="absolute right-0.5 bottom-0.5 grid size-6.5 place-items-center rounded-full bg-cl-surface text-cl-ink shadow-[0_1px_4px_rgb(0_0_0/0.25)]" aria-hidden="true">
            {url ? <Pencil className="size-3.5" /> : <Plus className="size-3.5" />}
          </span>
        </button>
      </div>
      {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
    </div>
  );
}

function Tip({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="note" className="flex gap-3 rounded-2xl border border-cl-accent bg-cl-accent/7 px-4 py-3 text-sm">
      <Info className="mt-0.5 size-4.5 shrink-0 text-cl-accent" aria-hidden="true" />
      <div className="grid gap-0.5">
        <p className="font-semibold text-cl-accent">{title}</p>
        <p className="text-cl-ink-2">{children}</p>
      </div>
    </div>
  );
}

const fontChoices = (ids: readonly FontId[]) => ids.map((f) => ({ value: f, label: FONT_LABELS[f], labelStyle: { fontFamily: FONT_STACKS[f] } }));

/** The main color of the lower half of an uploaded photo, where it fades into the page; null if it can't be read. */
async function photoColor(url: string): Promise<string | null> {
  try {
    const img = new Image();
    img.src = stillUrl(url);
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, img.naturalHeight / 2, img.naturalWidth, img.naturalHeight / 2, 0, 0, 48, 48);
    return mainColor(ctx.getImageData(0, 0, 48, 48).data);
  } catch {
    return null;
  }
}

const TOP_BAR_BUTTONS = [
  { key: "share", name: "Share" },
  { key: "message", name: "Message" },
  { key: "subscribe", name: "Subscribe" },
] as const;

/**
 * The Header section: how the top of the page is arranged, the profile image,
 * the title and bio, and how the title looks. The title, bio and image are form
 * fields; everything else is part of the theme (`theme.header`, the title font
 * and color), so it previews, saves and publishes with the design.
 */
export function HeaderPanel({
  fields,
  inputs,
  list,
  media,
  disabled,
  page,
  now,
  subscribeButton,
  onSubscribeButton,
  topBar,
}: {
  fields: HeaderFields;
  /** The form's bindings of the two text fields. */
  inputs: { displayName: object; bio: object };
  list: AppearanceList;
  media: NonNullable<BlockEditorProps["media"]>;
  disabled: boolean;
  /** The page as the preview shows it. */
  page: ViewDocument;
  now: number;
  subscribeButton: boolean;
  onSubscribeButton: (on: boolean) => void;
  /** Presses of the top bar's buttons, by name. */
  topBar: Record<string, { total: number }>;
}) {
  const { theme } = list;
  const { messagesAllowed, messages, messagesHref } = useContext(AudienceContext);
  const [open, setOpen] = useState<"image" | "banner" | "logo" | "font" | null>(null);
  // The look offered after Hero is chosen, with a background taken from the photo.
  const [match, setMatch] = useState<ThemeInput | null>(null);
  // Arrow keys move through the layouts; a dialog opening at each step would get in the way.
  const byKey = useRef(false);
  const asked = useRef(0);
  const close = () => setOpen(null);
  const header = theme ? headerOf(theme) : null;
  const avatar = parseImageSrc(fields.avatarUrl);
  const photo = isMediaUrl(avatar) ? avatar : null;
  const asset = media.library.library?.assets.find((a) => a.url === photo);
  // On while the title font differs, and while the owner has just switched it on with both still equal.
  const [askedFont, setAskedFont] = useState(false);
  const ownFont = theme !== null && (askedFont || theme.font.heading !== theme.font.body);
  const problem = (key: "bannerUrl" | "logoUrl") => list.serverErrors[`theme.header.${key}`]?.[0];

  async function offerMatch(base: ThemeInput) {
    if (!photo) return;
    const turn = ++asked.current;
    const color = await photoColor(photo);
    if (!color || turn !== asked.current || (base.background.type === "solid" && base.background.color === color)) return;
    setMatch(matchThemeToBackground({ ...base, background: { type: "solid", color, gradientTo: color, gradientAngle: base.background.gradientAngle } }));
  }

  function choose(layout: ThemeHeader["layout"]) {
    asked.current++;
    list.updateHeader({ layout });
    if (byKey.current || !theme) return;
    if (layout === "banner" && !list.lastHeader.bannerUrl) setOpen("banner");
    if (layout === "hero") void offerMatch(withHeader(theme, { ...headerOf(theme), layout }));
  }

  return (
    <div className="grid min-w-0 gap-7 rounded-3xl border border-cl-line bg-cl-surface p-4 ed-md:p-6 ed-lg:rounded-none ed-lg:border-0 ed-lg:p-0 ed-lg:pb-10">
      {theme && header ? (
        <div
          className="grid gap-5"
          onKeyDownCapture={() => {
            byKey.current = true;
          }}
          onPointerDownCapture={() => {
            byKey.current = false;
          }}
        >
          <ChoiceGroup
            legend="Layout"
            name="header-layout"
            variant="cards"
            className="grid-cols-5 max-ed-md:gap-1.5"
            testId="header-layout"
            value={header.layout}
            choices={HEADER_LAYOUTS.map((l) => ({ value: l, label: LAYOUT_LABELS[l], preview: <LayoutArt layout={l} /> }))}
            onChange={choose}
          />
          {header.layout === "shape" && (
            <ChoiceGroup
              legend="Shape"
              name="header-shape"
              variant="cards"
              className="grid-cols-5 max-ed-md:gap-1.5"
              testId="header-shape"
              value={header.shape ?? "loop"}
              choices={HEADER_SHAPES.map((s) => ({ value: s, label: SHAPE_LABELS[s], preview: <ShapeArt shape={s} /> }))}
              onChange={(shape) => list.updateHeader({ shape })}
            />
          )}
        </div>
      ) : (
        <p className="rounded-2xl bg-cl-inset px-4 py-3 text-sm text-cl-ink-2">
          Your saved appearance can&apos;t be edited, so the header layout can&apos;t be changed either. Replace the appearance in Design first.
        </p>
      )}

      <ImageRow id="avatar-button" label="Profile image" url={avatar} error={fields.errors.avatarUrl} onOpen={() => setOpen("image")} />
      {header?.layout === "banner" && (
        <ImageRow
          id={themeFieldId("header.bannerUrl")}
          label="Banner image"
          hint={header.bannerUrl ? undefined : "Until you add one, visitors see the Classic layout."}
          url={header.bannerUrl ?? null}
          error={problem("bannerUrl")}
          onOpen={() => setOpen("banner")}
        />
      )}
      {header && !avatar && largeImage(header.layout) && (
        <Tip title="Add a profile image">{LAYOUT_LABELS[header.layout]} is made from your profile image. Until you add one, visitors see the Classic layout.</Tip>
      )}
      {header?.layout === "hero" && asset && Math.min(asset.width, asset.height) < SHARP && (
        <Tip title="For best quality, use a larger image">
          Hero looks best with a photo of at least {SHARP} × {SHARP} pixels. Yours is stored at {asset.width} × {asset.height}, so it may look blurry. Upload it
          again here, or choose a larger one.
        </Tip>
      )}
      {header?.layout === "cutout" && avatar && (
        <Tip title="Use a picture without a background">
          Cutout looks best with a PNG or WebP picture on a transparent background. Canva and most photo apps can remove a background.
        </Tip>
      )}
      {header?.layout === "hero" && photo && theme && (
        <button type="button" className={`${PILL_LINE} justify-self-start`} onClick={() => void offerMatch(theme)}>
          Match the page to this photo
        </button>
      )}

      <TextRow id="displayName" label="Title" used={fields.displayName.length} limit={60} error={fields.errors.displayName}>
        <input
          id="displayName"
          autoComplete="off"
          aria-invalid={fields.errors.displayName ? true : undefined}
          aria-describedby={`${fields.errors.displayName ? "displayName-error " : ""}displayName-count`}
          className={`${CONTROL} h-11.5`}
          {...inputs.displayName}
        />
      </TextRow>
      <TextRow id="bio" label="Bio" used={fields.bio.length} limit={300} error={fields.errors.bio}>
        <textarea
          id="bio"
          rows={5}
          aria-invalid={fields.errors.bio ? true : undefined}
          aria-describedby={`${fields.errors.bio ? "bio-error " : ""}bio-count`}
          className={`${CONTROL} min-h-27.5 resize-y py-3`}
          {...inputs.bio}
        />
      </TextRow>

      {theme && header && (
        <>
          <div role="group" aria-labelledby="title-style-label" className={PANEL_ROW}>
            <span id="title-style-label" className="text-sm font-medium">
              Title style
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ["Text", Type, !header.logoUrl, () => list.updateHeader({ logoUrl: undefined })],
                  ["Logo", ImageIcon, Boolean(header.logoUrl), () => setOpen("logo")],
                ] as const
              ).map(([label, Icon, on, go]) => (
                <button
                  key={label}
                  type="button"
                  id={label === "Logo" ? themeFieldId("header.logoUrl") : undefined}
                  aria-pressed={on}
                  aria-describedby={label === "Logo" && problem("logoUrl") ? "logo-error" : undefined}
                  onClick={go}
                  className="grid min-h-13.5 content-center justify-items-center gap-0.5 rounded-2xl border border-cl-line text-xs font-medium outline-none hover:border-cl-line-strong focus-visible:ring-2 focus-visible:ring-cl-accent aria-pressed:border-cl-ink aria-pressed:shadow-[inset_0_0_0_1px_var(--cl-ink)]"
                >
                  <Icon className="size-4.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
            {problem("logoUrl") && (
              <div className="ed-md:col-start-2">
                <ErrorText id="logo-error">{problem("logoUrl")}</ErrorText>
              </div>
            )}
          </div>
          {header.logoUrl ? (
            <ImageRow id="logo-button" label="Logo image" hint="Screen readers say your title in its place." url={header.logoUrl} onOpen={() => setOpen("logo")} />
          ) : (
            <>
              <SwitchRow
                id="header-own-font"
                label="Alternative title font"
                hint="Matches the page font by default"
                checked={ownFont}
                onChange={(on) => {
                  setAskedFont(on);
                  if (!on) list.update("font.heading", theme.font.body);
                }}
              />
              {ownFont && (
                <div className={PANEL_ROW}>
                  <span id="header-font-label" className="text-sm font-medium">
                    Title font
                  </span>
                  <button
                    type="button"
                    id="header-font"
                    aria-labelledby="header-font-label header-font"
                    aria-haspopup="dialog"
                    onClick={() => setOpen("font")}
                    className={`${CONTROL} flex h-11.5 items-center justify-between gap-2 text-left hover:bg-cl-inset`}
                  >
                    <span className="truncate" style={{ fontFamily: FONT_STACKS[theme.font.heading] }}>
                      {FONT_LABELS[theme.font.heading]}
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
                  </button>
                </div>
              )}
              <ThemeColor list={list} path="text.title" field="header.titleColor" label="Title color" value={theme.text.title ?? theme.text.color} />
            </>
          )}
        </>
      )}

      <SwitchRow
        id="subscribe-button"
        label="Subscribe button"
        hint="At the top right of your page, beside Share. People confirm by email, then appear under Audience."
        checked={subscribeButton}
        onChange={onSubscribeButton}
      />
      {subscribeButton && <SubscribeNotes />}
      <dl className="grid gap-1 rounded-2xl bg-cl-inset px-4 py-3 text-sm" aria-label="Clicks on the top bar's buttons" data-testid="top-bar-clicks">
        {TOP_BAR_BUTTONS.filter(({ key }) => key === "share" || (key === "message" ? Boolean(messagesAllowed && messages?.button) : subscribeButton)).map(({ key, name }) => (
          <div key={key} className="flex justify-between gap-3">
            <dt>{name}</dt>
            <dd className="tabular-nums" data-testid={`top-bar-${key}`}>
              {clickText(topBar[key]?.total ?? 0)}
            </dd>
          </div>
        ))}
      </dl>
      {messagesAllowed && (
        <p className="text-xs text-cl-ink-2">
          {messages?.button ? "Your page also has a Message button." : "Your page can have a Message button too."}{" "}
          <Link href={messagesHref} className="font-medium text-cl-ink underline underline-offset-2">
            Configure messages
          </Link>
        </p>
      )}

      {open === "image" && (
        <ImageDialog
          title="Profile image"
          id="header-image"
          kind={fields.imageKind}
          value={fields.avatarUrl}
          error={fields.errors.avatarUrl}
          onChange={(v) => fields.onChange("avatarUrl", v)}
          address
          media={media}
          disabled={disabled}
          onClose={close}
        />
      )}
      {(open === "banner" || open === "logo") && header && (
        <ImageDialog
          title={open === "banner" ? "Banner" : "Logo"}
          id={`header-${open}`}
          kind="background"
          direct={open === "logo"}
          value={(open === "banner" ? header.bannerUrl : header.logoUrl) ?? ""}
          onChange={(v) => list.updateHeader({ [open === "banner" ? "bannerUrl" : "logoUrl"]: v || undefined })}
          media={media}
          disabled={disabled}
          onClose={close}
        />
      )}
      {open === "font" && theme && (
        <EditorDialog open onClose={close} title="Title font" left width="max-w-97">
          <div className="grid gap-6 overflow-y-auto px-5 pt-2 pb-6">
            {(
              [
                ["Suggested", DISPLAY_FONT_IDS],
                ["Other", TEXT_FONT_IDS],
              ] as const
            ).map(([legend, ids]) => (
              <ChoiceGroup
                key={legend}
                legend={legend}
                name="header-title-font"
                variant="pills"
                className="grid-cols-2 gap-2.5"
                testId="title-font"
                value={theme.font.heading}
                choices={fontChoices(ids)}
                onChange={(f) => list.update("font.heading", f)}
              />
            ))}
          </div>
        </EditorDialog>
      )}
      {match && (
        <EditorDialog open onClose={() => setMatch(null)} title="Match the page to your photo?" left width="max-w-108">
          <div className="grid gap-4 overflow-y-auto px-5 pb-5">
            <div inert aria-hidden="true" className="h-64 overflow-hidden rounded-2xl bg-cl-inset pt-4" data-testid="match-preview">
              <div className="relative left-1/2 -ml-48.75 w-97.5 origin-top scale-45 overflow-hidden rounded-[2.5rem]">
                <ProfileView
                  document={{ ...page, theme: canonicalTheme(match), blocks: page.blocks.filter((b) => b.type === "link").slice(0, 3) }}
                  verified={false}
                  mode="preview"
                  now={now}
                />
              </div>
            </div>
            <p className="text-cl-ink-2">Your photo fades into the page. We can use a background color from it, with text and buttons that stay readable.</p>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" className={PILL_LINE} onClick={() => setMatch(null)}>
                Not now
              </button>
              <button
                type="button"
                className={PILL_INK}
                onClick={() => {
                  list.replaceWith(match);
                  setMatch(null);
                }}
              >
                Use this color
              </button>
            </div>
          </div>
        </EditorDialog>
      )}
    </div>
  );
}
