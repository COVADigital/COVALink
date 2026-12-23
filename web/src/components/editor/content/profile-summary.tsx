"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronRight, ExternalLink, ImageUp, Link2, Pencil, Plus, Search, Settings2, Trash, UsersRound } from "lucide-react";
import { useId, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { MAX_SOCIAL_ITEMS } from "@/features/blocks/definitions";
import { getSocialPlatform, SOCIAL_PLATFORMS } from "@/features/blocks/social-platforms";
import type { MediaKind } from "@/features/media/constants";
import { stillUrl } from "@/features/media/layout.mjs";
import { followersInputSchema, followersText, type Followers } from "@/features/profiles/followers";
import { isMediaUrl, parseImageSrc } from "@/lib/validation/media";
import { blockFieldId, type BlockEditorProps } from "../block-editors";
import { SocialMark, socialBrandColor } from "@/components/profile/social-mark";
import { ColorField } from "../design/fields";
import { rowLabel, type SocialRow } from "../block-items";
import { CANVA_URL, MediaPicker } from "../media-picker";
import type { BlockListState } from "../use-block-list";
import { DragHandle, EditorDialog, Field, IconCircle, PILL_INK, PILL_LINE, ROW } from "./ui";

/** The header fields of the page, shared with the Header section's form. */
export interface HeaderFields {
  displayName: string;
  bio: string;
  avatarUrl: string;
  errors: { displayName?: string; bio?: string; avatarUrl?: string };
  onChange: (field: "displayName" | "bio" | "avatarUrl", value: string) => void;
  followers: Followers | null;
  onFollowers: (next: Followers | null) => void;
  /** The upload size of the profile image: the larger one while the header draws it across the page. */
  imageKind: MediaKind;
}

/** Who the page is about, at the top of the list: each part opens a dialog to change it. */
export function ProfileSummary({ header, list, media, disabled }: { header: HeaderFields; list: BlockListState; media: NonNullable<BlockEditorProps["media"]>; disabled: boolean }) {
  const [dialog, setDialog] = useState<"image" | "text" | "social" | "followers" | null>(null);
  const image = parseImageSrc(header.avatarUrl);
  const social = list.items.find((i) => i.type === "social" && !i.archived);
  const platforms = (social?.rows ?? []).flatMap((r) => (r.hidden ? [] : (getSocialPlatform(r.platform) ?? [])));
  const close = () => setDialog(null);
  return (
    <div className="flex items-center gap-3.5 ed-lg:-mt-3.5">
      <button
        type="button"
        disabled={disabled}
        aria-label="Change profile image"
        onClick={() => setDialog("image")}
        className="group/avatar relative grid size-15 shrink-0 place-items-center overflow-hidden rounded-full bg-cl-ink text-xl font-semibold text-cl-surface outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2 focus-visible:ring-offset-cl-surface disabled:cursor-not-allowed"
      >
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- the owner's chosen image, as the preview shows it
          <img src={stillUrl(image)} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
        ) : (
          header.displayName.trim().charAt(0).toUpperCase() || "?"
        )}
        <span className="absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 group-hover/avatar:opacity-100 group-focus-visible/avatar:opacity-100" aria-hidden="true">
          <Pencil className="size-4.5" />
        </span>
      </button>
      <div className="grid min-w-0 flex-1 justify-items-start gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setDialog("text")}
          className="-mx-1.5 grid max-w-full gap-0.5 rounded-lg px-1.5 py-0.5 text-left outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent disabled:cursor-not-allowed"
        >
          <span className="sr-only">Edit title and bio: </span>
          <span className="truncate text-base font-semibold">{header.displayName.trim() || "Add a title"}</span>
          <span className="truncate text-sm text-cl-ink-2">{header.bio.trim() || "Add a bio"}</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setDialog("social")}
          className="relative -mx-1 flex min-h-6 items-center gap-1 rounded-full px-1 outline-none hover:opacity-75 focus-visible:ring-2 focus-visible:ring-cl-accent disabled:cursor-not-allowed max-ed-lg:min-h-11 max-ed-lg:after:absolute max-ed-lg:after:-inset-x-2 max-ed-lg:after:inset-y-0"
        >
          <span className="sr-only">{social ? "Edit social icons" : "Add social icons"}</span>
          {platforms.slice(0, 8).map((p, i) => (
            <span key={i} className="grid size-5.5 place-items-center text-[0.625rem] leading-none font-semibold" aria-hidden="true">
              <SocialMark platform={p.id} className="size-5.5" />
            </span>
          ))}
          <span className="grid size-5.5 place-items-center rounded-full border border-dashed border-cl-line-strong" aria-hidden="true">
            <Plus className="size-3" />
          </span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setDialog("followers")}
          className="-mx-1 flex min-h-6 max-w-full items-center gap-1.5 rounded-full px-1 text-xs text-cl-ink-2 outline-none hover:text-cl-ink focus-visible:ring-2 focus-visible:ring-cl-accent disabled:cursor-not-allowed max-ed-lg:min-h-11"
        >
          <UsersRound className="size-3.5 shrink-0" aria-hidden="true" />
          {header.followers ? (
            <span className="truncate">
              <span className="sr-only">Edit total followers: </span>
              {followersText(header.followers)}
            </span>
          ) : (
            "Show total followers"
          )}
        </button>
      </div>

      {dialog === "image" && (
        <ImageDialog
          title="Profile image"
          id="profile-image"
          kind={header.imageKind}
          value={header.avatarUrl}
          error={header.errors.avatarUrl}
          onChange={(v) => header.onChange("avatarUrl", v)}
          address
          media={media}
          disabled={disabled}
          onClose={close}
        />
      )}
      {dialog === "text" && (
        <EditorDialog open onClose={close} title="Title and bio">
          <form
            className="grid gap-4 overflow-y-auto px-5 pt-1 pb-5"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              close();
            }}
          >
            <Field filled id="summary-title" label="Title" autoComplete="off" limit={60} value={header.displayName} error={header.errors.displayName} onChange={(e) => header.onChange("displayName", e.target.value)} />
            <Field filled id="summary-bio" label="Bio" rows={3} limit={300} value={header.bio} error={header.errors.bio} onChange={(e) => header.onChange("bio", e.target.value)} />
            <button type="submit" className={PILL_INK}>
              Done
            </button>
          </form>
        </EditorDialog>
      )}
      {dialog === "social" && <SocialDialog list={list} onClose={close} />}
      {dialog === "followers" && <FollowersDialog followers={header.followers} onChange={header.onFollowers} onClose={close} />}
    </div>
  );
}

/** The total the owner types in, with the day it was true. */
function FollowersDialog({ followers, onChange, onClose }: { followers: Followers | null; onChange: (next: Followers | null) => void; onClose: () => void }) {
  const [today] = useState(() => new Date().toLocaleDateString("sv")); // YYYY-MM-DD, in the owner's own time zone
  const [count, setCount] = useState(followers ? String(followers.count) : "");
  const [asOf, setAsOf] = useState(followers?.asOf ?? today);
  const [tried, setTried] = useState(false);
  const result = followersInputSchema.safeParse({ count: /^\d+$/.test(count.trim()) ? Number(count) : 0.5, asOf });
  const error = (field: "count" | "asOf") => {
    if (!tried) return undefined;
    if (field === "asOf" && asOf > today) return "Choose today or an earlier date";
    return result.error?.issues.find((i) => i.path[0] === field)?.message;
  };
  const apply = (next: Followers | null) => {
    onChange(next);
    onClose();
  };
  return (
    <EditorDialog open onClose={onClose} title="Show total followers">
      <form
        noValidate
        className="grid gap-4 overflow-y-auto px-5 pt-1 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setTried(true);
          if (result.success && asOf <= today) return apply(result.data);
          e.currentTarget.querySelector<HTMLInputElement>(result.error?.issues.some((i) => i.path[0] === "count") ? "#followers-count" : "#followers-date")?.focus();
        }}
      >
        <div>
          <h3 className="text-base font-semibold">Show your reach on your page</h3>
          <p className="text-cl-ink-2">Add up your followers on every platform. You type the total yourself: COVALink doesn&apos;t check it or keep it up to date, so your page also shows its month.</p>
        </div>
        <Field filled id="followers-count" label="Total followers" inputMode="numeric" autoComplete="off" maxLength={12} value={count} error={error("count")} hint="A whole number, like 12500." onChange={(e) => setCount(e.target.value)} />
        <Field filled id="followers-date" label="Counted on" type="date" min="2000-01-01" max={today} value={asOf} error={error("asOf")} onChange={(e) => setAsOf(e.target.value)} />
        <div className="grid gap-2">
          <button type="submit" className={PILL_INK}>
            {followers ? "Done" : "Add to page"}
          </button>
          <button type="button" className={PILL_LINE} onClick={() => (followers ? apply(null) : onClose())}>
            {followers ? "Remove from page" : "Cancel"}
          </button>
        </div>
      </form>
    </EditorDialog>
  );
}

/** Where an image of the header comes from: an upload, another site's address (where `address` allows it), or none. */
export function ImageDialog({
  title,
  id,
  kind,
  value,
  error,
  onChange,
  address = false,
  direct = false,
  media,
  disabled,
  onClose,
}: {
  title: string;
  /** Prefix of the picker's ids and test ids. */
  id: string;
  kind: MediaKind;
  value: string;
  error?: string;
  /** The new address, or "" for none. */
  onChange: (value: string) => void;
  address?: boolean;
  /** Starts with the uploads, without the list of sources. */
  direct?: boolean;
  media: NonNullable<BlockEditorProps["media"]>;
  disabled: boolean;
  onClose: () => void;
}) {
  const [step, setStep] = useState<"menu" | "uploads" | "address">(direct ? "uploads" : "menu");
  const [designing, setDesigning] = useState(false);
  const uploaded = isMediaUrl(value);
  const back = () => setStep("menu");
  if (step === "menu") {
    const sources = [
      {
        name: "Upload or choose an image or GIF",
        Icon: ImageUp,
        go: () => {
          setDesigning(false);
          setStep("uploads");
        },
      },
      ...(address ? [{ name: "Use an image address", Icon: Link2, go: () => setStep("address") }] : []),
      {
        name: "Design in Canva",
        Icon: ExternalLink,
        go: () => {
          window.open(CANVA_URL, "_blank", "noopener,noreferrer");
          setDesigning(true);
          setStep("uploads");
        },
      },
      ...(value
        ? [
            {
              name: "Remove the current image",
              Icon: Trash,
              go: () => {
                onChange("");
                onClose();
              },
            },
          ]
        : []),
    ];
    return (
      <EditorDialog open onClose={onClose} title={title} width="max-w-120" divider>
        <ul className="grid overflow-y-auto px-6 py-5">
          {sources.map(({ name, Icon, go }) => (
            <li key={name}>
              <button type="button" className={`${ROW} min-h-17 gap-4 px-3 text-base font-medium focus-visible:ring-inset`} onClick={go}>
                <span className="grid size-10 place-items-center rounded-full bg-cl-inset" aria-hidden="true">
                  <Icon className="size-4.5" />
                </span>
                <span className="flex-1">
                  {name}
                  {Icon === ExternalLink && <span className="sr-only"> (opens a new tab)</span>}
                </span>
                <ChevronRight className="size-4 text-cl-ink-2" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </EditorDialog>
    );
  }
  return (
    <EditorDialog open onClose={onClose} title={direct ? title : step === "uploads" ? "Your images" : "Image address"} width="max-w-120" divider back={direct ? undefined : back}>
      <form
        className="grid gap-4 overflow-y-auto p-5"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      >
        {step === "uploads" ? (
          <MediaPicker
            kind={kind}
            nouns={{ noun: "image", plural: "images" }}
            testId={id}
            id={`${id}-upload`}
            label="Your images"
            value={uploaded ? value : undefined}
            onSelect={(url) => onChange(url)}
            onClear={() => onChange("")}
            library={media.library}
            selectedInEditor={media.selectedInEditor}
            disabled={disabled}
            error={error}
            designing={designing}
          />
        ) : (
          <Field
            id="summary-avatar"
            label="Image address"
            type="url"
            inputMode="url"
            placeholder="https://example.com/photo.jpg"
            value={uploaded ? "" : value}
            error={error}
            hint="An https:// address of a square image."
            onChange={(e) => onChange(e.target.value)}
          />
        )}
        <button type="submit" className={PILL_INK}>
          Done
        </button>
      </form>
    </EditorDialog>
  );
}

/** The page's social icons: the first social block, or a new one at the top. */
function SocialDialog({ list, onClose }: { list: BlockListState; onClose: () => void }) {
  const item = list.items.find((i) => i.type === "social" && !i.archived);
  // The list of icons, choosing a platform, or the position of the icon being edited.
  const [step, setStep] = useState<"list" | "pick" | number>(item ? "list" : "pick");
  const [text, setText] = useState("");
  if (!item || step === "pick") {
    const found = SOCIAL_PLATFORMS.filter((p) => p.label.toLowerCase().includes(text.trim().toLowerCase()));
    return (
      <EditorDialog open onClose={onClose} title="Add icon" back={item ? () => setStep("list") : undefined}>
        <div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 px-5 pb-5">
          <div className="relative">
            <Search className="absolute top-1/2 left-4 size-4 -translate-y-1/2 text-cl-ink-2" aria-hidden="true" />
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search"
              aria-label="Search platforms"
              autoComplete="off"
              className="h-10 w-full rounded-xl bg-cl-inset pr-4 pl-11 text-base outline-none placeholder:text-cl-ink-2 focus-visible:ring-2 focus-visible:ring-cl-accent max-ed-lg:h-11"
            />
          </div>
          <ul className="-mx-2 h-90 overflow-y-auto [scrollbar-width:thin]">
            {found.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`${ROW} min-h-12 focus-visible:ring-inset`}
                  onClick={() => {
                    setText("");
                    setStep(item?.rows?.length ?? 0);
                    if (item) list.rows(item.id).add(p.id);
                    else list.addSocial(p.id);
                  }}
                >
                  <Mark platform={p.id} />
                  <span className="flex-1 text-base">{p.label}</span>
                  <ChevronRight className="size-4 text-cl-ink-2" aria-hidden="true" />
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="px-2 py-4 text-cl-ink-2">No platform matches “{text.trim()}”.</li>}
          </ul>
        </div>
      </EditorDialog>
    );
  }

  const rows = item.rows ?? [];
  const actions = list.rows(item.id);
  const { fields } = list.errorsFor(item);
  const row = typeof step === "number" ? rows[step] : undefined;
  if (typeof step === "number" && row) {
    const urlField = `items.${step}.url`;
    const platformId = blockFieldId(item.id, `items.${step}.platform`);
    const name = rowLabel(row);
    return (
      <EditorDialog open onClose={onClose} title={`${name} icon`} back={() => setStep("list")}>
        <form
          className="grid gap-4 overflow-y-auto px-5 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            list.touch(item.id, urlField);
            setStep("list");
          }}
        >
          <Field
            id={blockFieldId(item.id, urlField)}
            label="Profile address"
            type="url"
            inputMode="url"
            placeholder={getSocialPlatform(row.platform)?.placeholder}
            hint="Must start with https:// (added when you leave it out)."
            value={row.url}
            error={fields[urlField]}
            onChange={(e) => actions.change(step, "url", e.target.value)}
            onBlur={() => list.touch(item.id, urlField)}
          />
          <div className="grid gap-1.5">
            <label htmlFor={platformId} className="font-medium">
              Platform
            </label>
            <select id={platformId} value={row.platform} onChange={(e) => actions.change(step, "platform", e.target.value)} className="h-11 rounded-xl bg-cl-inset px-3 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
              {SOCIAL_PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <span className="font-medium">Icon color</span>
            {row.color ? (
              <>
                <ColorField path="social-icon" label="This icon" value={row.color} suggested={["#ffffff", "#000000", ...(socialBrandColor(row.platform) ? [socialBrandColor(row.platform)!] : [])]} onChange={(v) => actions.change(step, "color", v)} onPending={() => {}} />
                <button type="button" className={`${PILL_LINE} justify-self-start`} onClick={() => actions.change(step, "color", "")}>
                  Reset
                </button>
              </>
            ) : (
              <>
                <p className="text-cl-ink-2">Uses the color chosen for all icons in Design, Buttons.</p>
                <button type="button" className={`${PILL_LINE} justify-self-start`} onClick={() => actions.change(step, "color", socialBrandColor(row.platform) ?? "#000000")}>
                  Choose a color
                </button>
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={PILL_LINE}
              onClick={() => {
                // A block of icons needs one: removing the last sets the block aside instead.
                if (rows.length === 1) {
                  list.archive([item.id]);
                  return onClose();
                }
                actions.remove(step);
                setStep("list");
              }}
            >
              <Trash aria-hidden="true" />
              Remove
            </button>
            <button type="submit" className={PILL_INK}>
              Done
            </button>
          </div>
        </form>
      </EditorDialog>
    );
  }

  const page = list.inContainer("");
  const at = page.indexOf(item);
  const top = page.length > 1 && at === 0;
  const bottom = page.length > 1 && at === page.length - 1;
  return (
    <EditorDialog open onClose={onClose} title="Social icons">
      <div className="grid gap-5 overflow-y-auto px-5 pb-5">
        <div>
          <h3 className="font-semibold">Show people where else to find you</h3>
          <p className="text-cl-ink-2">Your accounts, as a row of icons that link to them.</p>
        </div>
        <SocialRows rows={rows} problem={(i) => Boolean(fields[`items.${i}.url`] ?? fields[`items.${i}.platform`])} onEdit={setStep} onMove={(from, to) => actions.move(from, to, "drag")} onShow={actions.show} />
        {page.length > 1 && (
          <fieldset className="mt-3">
            <legend className="font-semibold">Position</legend>
            <p className="mb-1 text-cl-ink-2">{top || bottom ? "Where the icons are on your page." : "The icons are between your other blocks. You can also drag them in your list."}</p>
            {(
              [
                ["Top", top, 0],
                ["Bottom", bottom, page.length - 1],
              ] as const
            ).map(([name, checked, to]) => (
              <label key={name} className="flex min-h-10 cursor-pointer items-center gap-3 max-ed-lg:min-h-11">
                <input type="radio" name="social-position" checked={checked} onChange={() => list.move(item.id, to, "drag")} className="size-5 accent-cl-ink outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2" />
                {name}
              </label>
            ))}
          </fieldset>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className={PILL_LINE}
            onClick={() => {
              list.edit(item.id);
              onClose();
            }}
          >
            <Settings2 aria-hidden="true" />
            Icon style
          </button>
          <button type="button" className={PILL_INK} disabled={rows.length >= MAX_SOCIAL_ITEMS} onClick={() => setStep("pick")}>
            <Plus aria-hidden="true" />
            Add social icon
          </button>
        </div>
      </div>
    </EditorDialog>
  );
}

const Mark = ({ platform }: { platform: string }) => (
  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-cl-inset text-xs font-semibold" aria-hidden="true">
    <SocialMark platform={platform} className="size-6" />
  </span>
);

/** The icons in page order: drag one, edit it, or turn it off. */
function SocialRows({ rows, problem, onEdit, onMove, onShow }: { rows: SocialRow[]; problem: (index: number) => boolean; onEdit: (index: number) => void; onMove: (from: number, to: number) => void; onShow: (index: number, on: boolean) => void }) {
  const dndId = useId();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const place = (key: string | number) => rows.findIndex((r) => r.key === key);
  const named = (key: string | number) => (rows[place(key)] ? rowLabel(rows[place(key)]) : "icon");
  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => over && onMove(place(active.id), place(over.id))}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => `Picked up ${named(active.id)}, position ${place(active.id) + 1} of ${rows.length}.`,
          onDragOver: ({ active, over }) => (over ? `${named(active.id)} is over position ${place(over.id) + 1}.` : undefined),
          onDragEnd: ({ active, over }) => (over ? `Dropped ${named(active.id)} at position ${place(over.id) + 1}.` : `Dropped ${named(active.id)}.`),
          onDragCancel: ({ active }) => `Cancelled. ${named(active.id)} stays where it was.`,
        },
      }}
    >
      <SortableContext items={rows.map((r) => r.key)} strategy={verticalListSortingStrategy}>
        <ul className="-mx-1 grid" aria-label="Social icons, in page order">
          {rows.map((row, index) => (
            <SocialRowLine key={row.key} row={row} problem={problem(index)} onEdit={() => onEdit(index)} onShow={(on) => onShow(index, on)} />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function SocialRowLine({ row, problem, onEdit, onShow }: { row: SocialRow; problem: boolean; onEdit: () => void; onShow: (on: boolean) => void }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: row.key });
  const name = rowLabel(row);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-dragging={isDragging || undefined}
      data-testid="social-icon"
      className="relative flex min-h-12.5 items-center gap-2.5 rounded-xl bg-cl-surface data-dragging:z-10 data-dragging:shadow-[0_8px_24px_rgb(0_0_0/0.16)]"
    >
      <DragHandle ref={setActivatorNodeRef} label={name} {...attributes} {...listeners} />
      <Mark platform={row.platform} />
      <span className="min-w-0 flex-1 truncate text-base">{name}</span>
      {problem && <span className="text-xs font-semibold text-cl-danger">Needs attention</span>}
      <IconCircle Icon={Pencil} quiet label={`Edit ${name}`} onClick={onEdit} />
      <Switch checked={!row.hidden} onCheckedChange={onShow} aria-label={`Show ${name} on page`} className="mx-1 data-[size=default]:h-5.5 data-[size=default]:w-10 *:data-[slot=switch-thumb]:size-4.5!" />
    </li>
  );
}
