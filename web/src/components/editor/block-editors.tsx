"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useId, type ComponentProps, type ComponentType, type ContextType } from "react";
import { FormField } from "@/components/auth/form-field";
import { EmailSetupNote, VerifyToCollectNote, VisitorAddressNote } from "@/components/email-setup-note";
import { MessagingNotes } from "@/components/messages/notes";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { IMAGE_ALT_MAX, MAX_PRODUCT_PHOTOS, MAX_SOCIAL_ITEMS, type EditableBlockType } from "@/features/blocks/definitions";
import { stillUrl } from "@/features/media/layout.mjs";
import { getSocialPlatform, SOCIAL_PLATFORMS } from "@/features/blocks/social-platforms";
import type { MessageIntro } from "@/features/messaging/settings";
import { siteGap, type NoticeCounts, type NotifySite } from "@/features/presave-notify/rules";
import { coverCopyBarred } from "@/features/media/cover-fields";
import { isMediaUrl } from "@/lib/validation/media";
import { rowLabel, SPACER_SIZES, type EditableItem } from "./block-items";
import { LayoutChoice, SONG_CHOICES } from "./content/layout-choice";
import { clickText } from "./content/types";
import { MediaPicker, type MediaLibraryState } from "./media-picker";

/**
 * Field editors for the editable block types (editors are client-only
 * and keyed by the same `type` as definitions and renderers). Each receives
 * raw string values; validation messages come from the shared input schemas.
 * Field ids are `blk-{blockId}-{field}`, which the list uses to move focus;
 * a social row's fields are `items.{index}.platform` / `items.{index}.url`.
 */
export interface BlockEditorProps {
  item: EditableItem;
  /** Messages to show now, by field (already filtered for touched/submitted). */
  errors: Record<string, string | undefined>;
  onChange: (field: string, value: string) => void;
  onBlur: (field: string) => void;
  /** Social rows: add, remove, move, edit a row's field, and show or hide it. */
  socialRows: {
    add: (platform?: string) => void;
    remove: (index: number) => void;
    move: (from: number, to: number, via: "up" | "down" | "drag") => void;
    change: (index: number, field: "platform" | "url" | "color", value: string) => void;
    show: (index: number, on: boolean) => void;
  };
  /** Product photos: add one by its address, remove, move (Move up / Move down keep focus and announce), and describe. */
  photos: {
    add: (src: string) => void;
    remove: (index: number) => void;
    move: (from: number, to: number, via: "up" | "down" | "drag") => void;
    alt: (index: number, value: string) => void;
  };
  /** Presses of each part of the block (a social icon by its position), for the editor's counts. */
  targets?: Record<string, { total: number }>;
  /** The collection the block is in, if any. */
  collection?: EditableItem;
  /** The owner's image library (for image blocks); null when it isn't available. */
  media: { library: MediaLibraryState; selectedInEditor: readonly string[] } | null;
}

export const blockFieldId = (blockId: string, field: string) => `blk-${blockId}-${field}`;

/** Ids of a social row's controls (focus targets after a move or removal). */
export const rowControlId = (blockId: string, index: number, control: "up" | "down" | "remove") =>
  `${blockFieldId(blockId, `items.${index}`)}-${control}`;

/** Ids of a product photo's controls. */
export const photoControlId = (blockId: string, index: number, control: "up" | "down" | "remove") =>
  `${blockFieldId(blockId, `photos.${index}`)}-${control}`;

/** 40 px on desktop, 44 px below 75rem, where touch is likely. */
export const TOUCH_TARGET = "min-h-10 max-ed-lg:min-h-11";
export const TOUCH_ICON = "size-10 max-ed-lg:size-11";

/**
 * What the Subscribe and Message blocks depend on, decided on the server: whether email
 * works, whether the operator allows the block, whether the owner is an
 * administrator (who gets a pointer to the fix), and whether the owner's email
 * is verified (sign-ups need it).
 */
export const AudienceContext = createContext<{
  emailReady: boolean;
  visitorsKnown: boolean;
  subscribeEnabled: boolean;
  admin: boolean;
  ownerVerified: boolean;
  /** The operator's switch for messages. */
  messagesAllowed: boolean;
  /** This profile's message form, or null while its messages are off. */
  messages: MessageIntro | null;
  /** Where messages are configured. */
  messagesHref: string;
  /** Where emails about new subscribers are switched on. */
  subscriberEmailsHref: string;
  /** Get Notified on pre-saves: what the site and the account provide, its daily limit, and each block's counts. */
  notify: { site: NotifySite; dailyLimit: number; counts: Record<string, NoticeCounts> };
}>({ emailReady: true, visitorsKnown: true, subscribeEnabled: true, admin: false, ownerVerified: true, messagesAllowed: true, messages: null, messagesHref: "/dashboard/messages", subscriberEmailsHref: "/dashboard/audience", notify: { site: { enabled: false, emailReady: true, visitorsKnown: true, ownerVerified: true, terms: true, privacy: true }, dailyLimit: 500, counts: {} } });

/** The Subscribe and Message parts visitors get, decided as the public page does, so the preview shows no more. */
export function audienceLive(a: ContextType<typeof AudienceContext>) {
  const ready = a.emailReady && a.visitorsKnown && a.ownerVerified;
  return { subscribeLive: ready && a.subscribeEnabled, notify: siteGap(a.notify.site) ? undefined : { news: a.subscribeEnabled }, messages: (ready && a.messagesAllowed && a.messages) || undefined };
}

/** The field focused when a block is added. */
export const FIRST_FIELD: Record<EditableBlockType, string> = {
  link: "title",
  heading: "text",
  text: "markdown",
  divider: "style",
  social: "items.0.platform",
  email: "label",
  phone: "label",
  contact: "firstName",
  spacer: "size",
  image: "src",
  video: "url",
  music: "url",
  subscribe: "title",
  message: "title",
  collection: "title",
  product: "title",
  presave: "title",
};

function TextArea({
  item,
  field,
  label,
  hint,
  rows,
  errors,
  onChange,
  onBlur,
}: BlockEditorProps & { field: string; label: string; hint?: string; rows: number }) {
  const id = blockFieldId(item.id, field);
  const error = errors[field];
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        rows={rows}
        value={item.values[field] ?? ""}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(field, e.target.value)}
        onBlur={() => onBlur(field)}
      />
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

function Choice({
  item,
  field,
  label,
  options,
  onChange,
}: Pick<BlockEditorProps, "item" | "onChange"> & { field: string; label: string; options: [value: string, label: string][] }) {
  const id = blockFieldId(item.id, field);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={item.values[field]}
        onChange={(e) => onChange(field, e.target.value)}
        className="h-11 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-10"
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

const ALIGN_OPTIONS: [string, string][] = [
  ["inherit", "Theme default"],
  ["left", "Left"],
  ["center", "Center"],
];

function HeadingEditor(props: BlockEditorProps) {
  const { item, errors, onChange, onBlur } = props;
  return (
    <>
      <FormField
        id={blockFieldId(item.id, "text")}
        label="Heading text"
        value={item.values.text ?? ""}
        error={errors.text}
        onChange={(e) => onChange("text", e.target.value)}
        onBlur={() => onBlur("text")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Choice item={item} field="size" label="Size" options={[["sm", "Small"], ["md", "Medium"], ["lg", "Large"]]} onChange={onChange} />
        <Choice item={item} field="align" label="Alignment" options={ALIGN_OPTIONS} onChange={onChange} />
      </div>
    </>
  );
}

function TextEditor(props: BlockEditorProps) {
  // A rule that changes the card's title needs the card: turning it off would leave a rule that can't be saved.
  const titled = props.item.values.card === "true" && props.item.rules?.some((r) => r.then === "change");
  // A plain text is all on the page, so a locked one stays a card.
  const locked = props.item.values.card === "true" && Boolean(props.item.values.lock) && props.item.values.lock !== "none";
  return (
    <>
      <ProductSwitch {...props} field="card" label="Show as card" disabled={locked || titled} hint={locked ? "Remove the lock first." : titled ? "Remove the title rule first." : undefined} />
      {props.item.values.card === "true" && <Text {...props} field="title" label="Title (optional)" />}
      <TextArea
        {...props}
        field="markdown"
        label="Text"
        hint="Use **bold**, *italic* and [link text](https://example.com). Leave a blank line between paragraphs."
        rows={5}
      />
      <Choice item={props.item} field="align" label="Alignment" options={ALIGN_OPTIONS} onChange={props.onChange} />
    </>
  );
}

function DividerEditor({ item, onChange }: BlockEditorProps) {
  return <Choice item={item} field="style" label="Style" options={[["line", "Line"], ["dots", "Dots"], ["fade", "Fade"]]} onChange={onChange} />;
}

/** A single-line text field bound to `item.values[field]`. */
function Text({
  item,
  errors,
  onChange,
  onBlur,
  field,
  label,
  type,
  inputMode,
  autoComplete,
  placeholder,
  hint,
}: BlockEditorProps & { field: string; label: string } & Pick<
    ComponentProps<typeof FormField>,
    "type" | "inputMode" | "autoComplete" | "placeholder" | "hint"
  >) {
  return (
    <FormField
      id={blockFieldId(item.id, field)}
      label={label}
      type={type}
      inputMode={inputMode}
      autoComplete={autoComplete}
      placeholder={placeholder}
      hint={hint}
      value={item.values[field] ?? ""}
      error={errors[field]}
      onChange={(e) => onChange(field, e.target.value)}
      onBlur={() => onBlur(field)}
    />
  );
}

const STYLE_OPTIONS: [string, string][] = [
  ["inherit", "Theme default"],
  ["icon", "Icons"],
  ["pill", "Icons with names"],
];
const PLATFORM_OPTIONS = SOCIAL_PLATFORMS.map((p) => [p.id, p.label] as const);

/**
 * Social links. Rows are ordered with Move up / Move down (the list
 * moves focus and announces each move); nested drag-and-drop isn't offered.
 */
function SocialEditor({ item, errors, onChange, onBlur, socialRows: rows, targets }: BlockEditorProps) {
  const list = item.rows ?? [];
  const listError = errors.items;
  const addId = blockFieldId(item.id, "items");
  return (
    <>
      <Choice item={item} field="style" label="Style" options={STYLE_OPTIONS} onChange={onChange} />
      <fieldset className="grid gap-3" aria-describedby={listError ? `${addId}-error` : undefined}>
        <legend className="mb-1 text-sm font-medium">Social links</legend>
        {list.length > 0 && (
          <ol className="grid gap-3" aria-label="Social links, in page order">
            {list.map((row, index) => {
              const name = `link ${index + 1} (${rowLabel(row)})`;
              const platformId = blockFieldId(item.id, `items.${index}.platform`);
              const urlField = `items.${index}.url`;
              const platform = getSocialPlatform(row.platform);
              return (
                <li key={row.key} className="grid gap-3 rounded-lg border p-3" data-testid="social-row">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Link {index + 1} of {list.length} · {rowLabel(row)} · <span data-testid="social-clicks">{clickText(targets?.[index]?.total ?? 0)}</span>
                    </span>
                    <div className="flex items-center gap-0.5">
                      <Switch checked={!row.hidden} aria-label={`Show ${name} on page`} onCheckedChange={(on) => rows.show(index, on)} className="mx-3" />
                      <Button
                        id={rowControlId(item.id, index, "up")}
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={TOUCH_ICON}
                        aria-label={`Move ${name} up`}
                        disabled={index === 0}
                        onClick={() => rows.move(index, index - 1, "up")}
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        id={rowControlId(item.id, index, "down")}
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={TOUCH_ICON}
                        aria-label={`Move ${name} down`}
                        disabled={index === list.length - 1}
                        onClick={() => rows.move(index, index + 1, "down")}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                      <Button
                        id={rowControlId(item.id, index, "remove")}
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={TOUCH_ICON}
                        aria-label={`Remove ${name}`}
                        onClick={() => rows.remove(index)}
                      >
                        <Trash aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor={platformId}>Platform</Label>
                    <select
                      id={platformId}
                      value={row.platform}
                      onChange={(e) => rows.change(index, "platform", e.target.value)}
                      className="h-11 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-10"
                    >
                      {PLATFORM_OPTIONS.map(([value, text]) => (
                        <option key={value} value={value}>
                          {text}
                        </option>
                      ))}
                    </select>
                  </div>
                  <FormField
                    id={blockFieldId(item.id, urlField)}
                    label="Profile address"
                    type="url"
                    inputMode="url"
                    placeholder={platform?.placeholder}
                    value={row.url}
                    error={errors[urlField]}
                    onChange={(e) => rows.change(index, "url", e.target.value)}
                    onBlur={() => onBlur(urlField)}
                  />
                </li>
              );
            })}
          </ol>
        )}
        {listError && (
          <p id={`${addId}-error`} className="text-xs text-destructive">
            {listError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            id={addId}
            type="button"
            variant="outline"
            size="sm"
            className={TOUCH_TARGET}
            disabled={list.length >= MAX_SOCIAL_ITEMS}
            aria-invalid={listError ? true : undefined}
            onClick={() => rows.add()}
          >
            <Plus aria-hidden="true" />
            Add social link
          </Button>
          <span className="text-xs text-muted-foreground">
            {list.length} of {MAX_SOCIAL_ITEMS}
          </span>
        </div>
      </fieldset>
    </>
  );
}

function EmailEditor(props: BlockEditorProps) {
  return (
    <>
      <Text {...props} field="label" label="Button label" />
      <Text {...props} field="email" label="Email address" type="email" inputMode="email" autoComplete="off" placeholder="you@example.com" />
      <Text {...props} field="subject" label="Subject (optional)" />
    </>
  );
}

function PhoneEditor(props: BlockEditorProps) {
  return (
    <>
      <Text {...props} field="label" label="Button label" />
      <Text
        {...props}
        field="phone"
        label="Phone number"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        placeholder="+1 555 010 0100"
        hint="Start with + for international."
      />
    </>
  );
}

function ContactEditor(props: BlockEditorProps) {
  return (
    <>
      <Text {...props} field="label" label="Button label" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Text {...props} field="firstName" label="First name" autoComplete="off" />
        <Text {...props} field="lastName" label="Last name" autoComplete="off" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Text {...props} field="organization" label="Organization" autoComplete="off" />
        <Text {...props} field="jobTitle" label="Job title" autoComplete="off" />
      </div>
      <Text {...props} field="email" label="Email (optional)" type="email" inputMode="email" autoComplete="off" />
      <Text {...props} field="phone" label="Phone (optional)" type="tel" inputMode="tel" autoComplete="off" />
      <Text {...props} field="website" label="Website (optional)" type="url" inputMode="url" placeholder="example.com" />
      <TextArea {...props} field="note" label="Note (optional)" rows={3} />
      <p className="text-xs text-muted-foreground">Add a name or an organization.</p>
    </>
  );
}

function SpacerEditor({ item, onChange }: BlockEditorProps) {
  return (
    <Choice
      item={item}
      field="size"
      label="Height"
      options={Object.entries(SPACER_SIZES).map(([value, text]) => [value, text[0].toUpperCase() + text.slice(1)])}
      onChange={onChange}
    />
  );
}

const ASPECT_OPTIONS: [string, string][] = [
  ["auto", "Original shape"],
  ["square", "Square (1:1)"],
  ["wide", "Wide (16:9)"],
  ["portrait", "Portrait (4:5)"],
];
const IMAGE_NOUNS = { noun: "image", plural: "images" };

/**
 * Uploaded image. Any image in the shared library can be chosen;
 * its reported size only feeds the preview. A decorative image has
 * no description and can't be a link: the fields stay visible and
 * their messages say what to change, so nothing typed is dropped silently.
 */
function ImageEditor(props: BlockEditorProps) {
  const { item, errors, onChange, onBlur, media } = props;
  const src = item.values.src ?? "";
  const decorative = item.values.decorative === "true";
  const decorativeId = blockFieldId(item.id, "decorative");
  return (
    <>
      {media ? (
        <MediaPicker
          kind="background"
          testId="image"
          nouns={IMAGE_NOUNS}
          id={blockFieldId(item.id, "src")}
          label="Image"
          value={isMediaUrl(src) ? src : undefined}
          onSelect={(url, asset) => {
            onChange("src", url);
            onChange("width", String(asset.width));
            onChange("height", String(asset.height));
            onBlur("src");
          }}
          library={media.library}
          selectedInEditor={media.selectedInEditor}
          disabled={false}
          error={errors.src}
        />
      ) : (
        <p className="text-sm text-muted-foreground">Your uploaded images aren&apos;t available here. Reload the page to try again.</p>
      )}
      <div className="flex items-center gap-3">
        <Switch
          id={decorativeId}
          className="max-sm:after:-inset-y-[13px]"
          checked={decorative}
          aria-describedby={`${decorativeId}-hint`}
          onCheckedChange={(v) => onChange("decorative", String(v))}
        />
        <div className="grid gap-0.5">
          <Label htmlFor={decorativeId}>Decorative image</Label>
          <p id={`${decorativeId}-hint`} className="text-xs text-muted-foreground">
            Screen readers skip it. Only for images that add nothing.
          </p>
        </div>
      </div>
      <Text
        {...props}
        field="alt"
        label={decorative ? "Description (leave empty)" : "Description (alt text)"}
        hint="What it shows, for people who can't see it."
      />
      <Text {...props} field="caption" label="Caption (optional)" />
      <Text
        {...props}
        field="href"
        label="Link (optional)"
        type="url"
        inputMode="url"
        placeholder="example.com"
      />
      <Choice item={item} field="aspect" label="Shape" options={ASPECT_OPTIONS} onChange={onChange} />
    </>
  );
}

/** A provider link and an optional title. The block's server-side rules decide what's accepted. */
const embedEditor = (hint: string, placeholder: string, song = false) =>
  function EmbedEditor(props: BlockEditorProps) {
    const { item, errors, onChange, onBlur, media, collection } = props;
    const cover = item.values.cover ?? "";
    const line = item.values.line ?? "";
    return (
      <>
        <Text {...props} field="url" label="Link" type="url" inputMode="url" placeholder={placeholder} hint={hint} />
        <Text {...props} field="title" label="Title (optional)" hint={item.values.title ? undefined : "Helps search and screen readers."} />
        <ProductSwitch {...props} field="showTitle" label="Show title" on={item.values.showTitle !== "false"} />
        {song && (
          <>
            <Text {...props} field="line" label="Line under the title (optional)" placeholder="Single • 2026" hint={line.length > 48 ? `${line.length} / 60 characters` : undefined} />
            <ProductSwitch {...props} field="isNew" label="NEW tag" />
          </>
        )}
        {media ? (
          <div className="grid gap-1.5">
            <MediaPicker
              kind="background"
              testId="cover"
              nouns={IMAGE_NOUNS}
              id={blockFieldId(item.id, "cover")}
              label="Cover picture (optional)"
              value={isMediaUrl(cover) ? cover : undefined}
              onSelect={(url) => {
                onChange("cover", url);
                onBlur("cover");
              }}
              onClear={() => {
                onChange("cover", "");
                onBlur("cover");
              }}
              library={media.library}
              selectedInEditor={media.selectedInEditor}
              disabled={false}
              error={errors.cover}
            />
            {!cover && (
              <p className="text-xs text-muted-foreground">
                {coverCopyBarred(item.values.url) ? "Deezer covers can't be copied, so choose your own." : "Empty uses the provider's picture."}
              </p>
            )}
          </div>
        ) : null}
        {song &&
          (collection ? (
            <p className="text-xs text-muted-foreground" data-testid="song-size-note">
              Its collection decides how this song looks.
            </p>
          ) : (
            <LayoutChoice item={item} choices={SONG_CHOICES} value={item.values.layout || "expanded"} onChange={(v) => onChange("layout", v)} title="Display" />
          ))}
      </>
    );
  };

const VideoEditor = embedEditor("A YouTube, Vimeo, Dailymotion, Streamable, Loom, Twitch, Kick or Rumble link.", "https://www.youtube.com/watch?v=…");
const MusicEditor = embedEditor("A Spotify, SoundCloud, Deezer, Mixcloud, Apple Music, Apple Podcasts, Audiomack, Bandcamp or TIDAL link.", "https://open.spotify.com/track/…", true);

/** Why visitors don't see a Subscribe block or the Subscribe button yet, if they don't. */
export function SubscribeNotes() {
  const { emailReady, visitorsKnown, subscribeEnabled, admin, ownerVerified } = useContext(AudienceContext);
  return (
    <>
      {!emailReady && <EmailSetupNote admin={admin} />}
      {emailReady && !visitorsKnown && <VisitorAddressNote admin={admin} />}
      {emailReady && visitorsKnown && !subscribeEnabled && (
        <p role="note" className="rounded-cl-md bg-cl-inset p-3 text-sm text-cl-ink-2">
          Subscribe is turned off on this server, so visitors don&apos;t see it.
        </p>
      )}
      {emailReady && visitorsKnown && subscribeEnabled && !ownerVerified && <VerifyToCollectNote />}
    </>
  );
}

function SubscribeEditor(props: BlockEditorProps) {
  return (
    <>
      <SubscribeNotes />
      <Text {...props} field="title" label="Title" />
      <Text {...props} field="description" label="Description (optional)" />
      <Text {...props} field="buttonLabel" label="Button label" />
      <p className="text-xs text-muted-foreground">
        Visitors confirm by email.
      </p>
    </>
  );
}

function MessageEditor(props: BlockEditorProps) {
  const { emailReady, visitorsKnown, admin, ownerVerified, messagesAllowed, messages, messagesHref } = useContext(AudienceContext);
  const settings = (label: string) => (
    <Link href={messagesHref} className="font-medium text-cl-ink underline underline-offset-2">
      {label}
    </Link>
  );
  return (
    <>
      <MessagingNotes state={{ emailReady, visitorsKnown, allowed: messagesAllowed, admin, ownerVerified }} />
      {!messages && (
        <p role="note" className="rounded-cl-md bg-cl-inset p-3 text-sm text-cl-ink-2">
          Messages are off for this profile, so visitors don&apos;t see this block. {settings("Turn them on")}
        </p>
      )}
      <Text {...props} field="title" label="Button label" />
      <p className="text-xs text-muted-foreground">
        Replies arrive under Messages. {messages && settings("Configure")}
      </p>
    </>
  );
}


/** One product photo: its picture, a handle to drag it, its description and the keyboard's Move up / Move down. */
function PhotoRow({ item, index, count, errors, photos, onBlur }: Pick<BlockEditorProps, "item" | "errors" | "photos" | "onBlur"> & { index: number; count: number }) {
  const photo = (item.photos ?? [])[index];
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: String(index) });
  const name = `photo ${index + 1}`;
  const altField = `photos.${index}.alt`;
  const altId = blockFieldId(item.id, altField);
  const error = errors[altField] ?? errors[`photos.${index}.src`];
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-testid="product-photo"
      data-dragging={isDragging || undefined}
      className="grid gap-3 rounded-lg border bg-background p-3 data-dragging:z-10 data-dragging:shadow-lg"
    >
      <div className="flex items-center gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- same-origin uploaded media, already resized */}
        <img src={stillUrl(photo.src)} alt="" width={48} height={48} className="size-12 shrink-0 rounded-md bg-muted object-cover" />
        <span className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
          Photo {index + 1} of {count}
          {index === 0 && " · Cover"}
        </span>
        <div className="flex items-center gap-0.5">
          <Button
            ref={setActivatorNodeRef}
            type="button"
            variant="ghost"
            size="icon"
            className={`${TOUCH_ICON} cursor-grab touch-none`}
            aria-label={`Drag ${name} to reorder`}
            {...attributes}
            {...listeners}
          >
            <GripVertical aria-hidden="true" />
          </Button>
          <Button id={photoControlId(item.id, index, "up")} type="button" variant="ghost" size="icon" className={TOUCH_ICON} aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => photos.move(index, index - 1, "up")}>
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button id={photoControlId(item.id, index, "down")} type="button" variant="ghost" size="icon" className={TOUCH_ICON} aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => photos.move(index, index + 1, "down")}>
            <ArrowDown aria-hidden="true" />
          </Button>
          <Button id={photoControlId(item.id, index, "remove")} type="button" variant="ghost" size="icon" className={TOUCH_ICON} aria-label={`Remove ${name}`} onClick={() => photos.remove(index)}>
            <Trash aria-hidden="true" />
          </Button>
        </div>
      </div>
      <FormField
        id={altId}
        label={`Description of ${name}`}
        hint={`What it shows, for people who can't see it. Up to ${IMAGE_ALT_MAX} characters.`}
        maxLength={IMAGE_ALT_MAX}
        autoComplete="off"
        value={photo.alt}
        error={error}
        onChange={(e) => photos.alt(index, e.target.value)}
        onBlur={() => onBlur(altField)}
      />
    </li>
  );
}

const PRODUCT_NOUNS = { noun: "photo", plural: "photos" };

/** A product: where it is sold, one to eight photos (the first is the cover), and an optional price and description. */
function ProductEditor(props: BlockEditorProps) {
  const { item, errors, photos, media, onBlur } = props;
  const list = item.photos ?? [];
  const dndId = useId();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const full = list.length >= MAX_PRODUCT_PHOTOS;
  const addId = blockFieldId(item.id, "photos");
  const listError = errors.photos;
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) photos.move(Number(active.id), Number(over.id), "drag");
  };
  return (
    <>
      <Text {...props} field="title" label="Title" />
      <Text {...props} field="url" label="Link" type="url" inputMode="url" placeholder="https://store.example.com/product" hint="Visitors buy at the store." />
      <fieldset className="grid gap-3" aria-describedby={listError ? `${addId}-error` : undefined}>
        <legend className="mb-1 text-sm font-medium">
          Photos ({list.length} of {MAX_PRODUCT_PHOTOS})
        </legend>
        {list.length > 0 && (
          <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={list.map((_, i) => String(i))} strategy={rectSortingStrategy}>
              <ol className="grid gap-3" aria-label="Photos, the first is the cover" data-testid="product-photos">
                {list.map((p, index) => (
                  <PhotoRow key={`${index}-${p.src}`} item={item} index={index} count={list.length} errors={errors} photos={photos} onBlur={onBlur} />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        )}
        {listError && (
          <p id={`${addId}-error`} className="text-xs text-destructive">
            {listError}
          </p>
        )}
        {media ? (
          full ? (
            <p className="text-xs text-muted-foreground">That is the most photos a product can have. Remove one to add another.</p>
          ) : (
            <MediaPicker
              kind="background"
              testId="product"
              nouns={PRODUCT_NOUNS}
              id={addId}
              label={list.length === 0 ? "Add a photo" : "Add another photo"}
              value={undefined}
              onSelect={(url) => photos.add(url)}
              library={media.library}
              selectedInEditor={media.selectedInEditor}
              disabled={false}
            />
          )
        ) : (
          <p className="text-sm text-muted-foreground">Your uploaded images aren&apos;t available here. Reload the page to try again.</p>
        )}
      </fieldset>
      <Text {...props} field="price" label="Price (optional)" />
      <TextArea {...props} field="description" label="Description (optional)" rows={3} />
      <ProductSwitch {...props} field="onPage" label="Show on my page" hint="Also on Home." />
      <ProductSwitch {...props} field="commission" label="This link may earn me a commission" hint="Visitors are told." />
    </>
  );
}

function ProductSwitch({ item, field, label, hint, onChange, on = item.values[field] === "true", disabled }: Pick<BlockEditorProps, "item" | "onChange"> & { field: string; label: string; hint?: string; on?: boolean; disabled?: boolean }) {
  const id = blockFieldId(item.id, field);
  return (
    <div className="flex items-center gap-3">
      <Switch id={id} className="max-sm:after:-inset-y-[13px]" checked={on} disabled={disabled} aria-describedby={hint ? `${id}-hint` : undefined} onCheckedChange={(v) => onChange(field, String(v))} />
      <div className="grid gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        {hint && (
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

/** Links and pre-saves have their own screens, and a collection is edited in the list. */
export const BLOCK_EDITORS: Record<Exclude<EditableBlockType, "link" | "collection" | "presave">, ComponentType<BlockEditorProps>> = {
  heading: HeadingEditor,
  text: TextEditor,
  divider: DividerEditor,
  social: SocialEditor,
  email: EmailEditor,
  phone: PhoneEditor,
  contact: ContactEditor,
  spacer: SpacerEditor,
  image: ImageEditor,
  video: VideoEditor,
  music: MusicEditor,
  subscribe: SubscribeEditor,
  message: MessageEditor,
  product: ProductEditor,
};
