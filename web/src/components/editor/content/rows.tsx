"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Archive, Check, ChevronDown, CircleAlert, Copy, Eye, EyeOff, FolderClosed, MoreVertical, Pencil, Plus, Share, Trash, Zap } from "lucide-react";
import { useContext, useRef, useState, type ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BLOCK_DEFINITIONS, COLLECTION_LAYOUTS } from "@/features/blocks/definitions";
import { MAX_BLOCKS } from "@/features/blocks/input";
import { AudienceContext, audienceLive, blockFieldId, type BlockEditorProps } from "../block-editors";
import { hasThumbnail } from "@/features/blocks/power-ups";
import { countsClicks, itemLabel, validateItem, type EditableItem } from "../block-items";
import { ctrlId, type BlockListState } from "../use-block-list";
import { LayoutChoice, SONG_CHOICES } from "./layout-choice";
import { MoveMenu } from "./move-menu";
import { powerUpsOfItem } from "./power-ups";
import { BlockTile, ThumbnailButton } from "./thumbnail";
import { countOf, hostOf, type PanelProfile } from "./types";
import { CARD_CHOICE, DragHandle, IconCircle } from "./ui";

/** The id of a collection's drop area (the collection itself is sortable under its own id). */
export const dropId = (collection: string) => `drop-${collection}`;

/** What every row needs from the panel. */
export interface RowContext {
  list: BlockListState;
  disabled: boolean;
  media: BlockEditorProps["media"];
  profile: PanelProfile;
  /** The blocks ticked while selecting several, or null. */
  ticked: ReadonlySet<string> | null;
  onTick: (id: string) => void;
  onShare: (item: EditableItem) => void;
  onDeleteCollection: (item: EditableItem) => void;
  onAdd: (where: { before?: string; collection?: string }) => void;
  /** Rows of the Shop tab: every product in shop order, with no collections. */
  shop?: boolean;
}

const menuRow = "min-h-11 rounded-lg ed-lg:min-h-8";

/** On a computer the handle waits at the card's left edge until the card is pointed at. */
const HANDLE =
  "ed-lg:absolute ed-lg:top-1/2 ed-lg:-left-3 ed-lg:z-10 ed-lg:h-9 ed-lg:-translate-y-1/2 ed-lg:border ed-lg:border-cl-line ed-lg:bg-cl-surface ed-lg:[@media(hover:hover)]:opacity-0 ed-lg:group-hover/row:opacity-100! ed-lg:focus-visible:opacity-100!";

/** Shows or hides a block. Always there for a hidden block, and on touch; otherwise on hover and focus. */
function Visibility({ item, list, disabled }: { item: EditableItem; list: BlockListState; disabled: boolean }) {
  // A phone too narrow for it has the same switch in the row's menu.
  const quiet = item.visible
    ? "max-[23rem]:hidden ed-lg:[@media(hover:hover)]:opacity-0 ed-lg:group-hover/row:opacity-100! ed-lg:group-focus-within/row:opacity-100!"
    : "";
  return (
    <>
      {!item.visible && (
        <span className="text-xs font-medium text-cl-ink-2 max-ed-md:sr-only" data-testid="block-hidden-badge">
          Hidden
        </span>
      )}
      <IconCircle
        Icon={item.visible ? Eye : EyeOff}
        quiet
        role="switch"
        aria-checked={item.visible}
        label={`Show “${itemLabel(item)}” on page`}
        disabled={disabled}
        className={quiet}
        onClick={() => list.setVisible([item.id], !item.visible)}
      />
    </>
  );
}

function Attention() {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-cl-danger">
      <CircleAlert className="size-3.5" aria-hidden="true" />
      <span className="max-ed-md:sr-only">Needs attention</span>
    </span>
  );
}

/** The power-ups that are on, as small icons named for screen readers. */
function PowerUpStates({ item }: { item: EditableItem }) {
  return powerUpsOfItem(item).map(({ id, title, Icon, state }) => {
    const on = state(item);
    return (
      on && (
        <span key={id} title={`${title}: ${on}`} className="shrink-0">
          <Icon className="size-3" aria-hidden="true" />
          <span className="sr-only">
            , {title}: {on}
          </span>
        </span>
      )
    );
  });
}

/** Which border a card has. State is never colour alone: "Hidden" and "Needs attention" are written out too. */
const edge = (item: EditableItem, attention: boolean, selected: boolean) =>
  attention ? "border-cl-danger" : selected ? "border-cl-ink" : item.visible ? "border-cl-line" : "border-dashed border-cl-line-strong";

function useCard(item: EditableItem, { list, disabled, ticked }: RowContext) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: item.id, disabled: disabled || ticked !== null });
  const selected = list.selected === item.id;
  const label = itemLabel(item);
  return {
    grab: { ref: setActivatorNodeRef, label, disabled, "data-testid": "block-drag-handle", ...attributes, ...listeners },
    selected,
    label,
    card: {
      ref: setNodeRef,
      style: { transform: CSS.Translate.toString(transform), transition },
      // Focus anywhere in the card selects it, so keyboard users get the mark in the preview too.
      onFocus: () => list.select(item.id),
      "data-testid": "block-card",
      "data-block-id": item.id,
      "data-block-type": item.type,
      "data-dragging": isDragging || undefined,
      "data-selected": selected || undefined,
      "aria-label": `${BLOCK_DEFINITIONS[item.type].label}: ${label}`,
      "aria-current": selected ? ("true" as const) : undefined,
      "aria-details": selected && item.visible ? `profile-block-${item.id}` : undefined,
    },
  };
}

/** The mouse's way to add a block in a certain place; "Add" and the Move menu do the same for everyone else. */
function InsertHere({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      onClick={onClick}
      className="group/insert absolute inset-x-6 -top-[0.9375rem] hidden h-3.5 place-items-center opacity-0 before:absolute before:inset-x-0 before:border-t before:border-dashed before:border-cl-line-strong hover:opacity-100 ed-lg:grid"
    >
      <span className="relative grid size-3.5 place-items-center rounded-full bg-cl-ink text-cl-surface">
        <Plus className="size-2.5" />
      </span>
    </button>
  );
}

/** One block in the list. Its name opens its settings. */
export function BlockRow({ item, ctx, insert = false }: { item: EditableItem; ctx: RowContext; insert?: boolean }) {
  const { list, disabled, media, profile, ticked, onTick } = ctx;
  const { grab, selected, label, card } = useCard(item, ctx);
  const { attention } = list.errorsFor(item);
  const [renaming, setRenaming] = useState(false);
  const doneRenaming = () => {
    setRenaming(false);
    list.focus(ctrlId(item.id, "toggle"));
  };
  const count = countOf(item, profile);
  const host = item.type === "link" || item.type === "product" ? hostOf(item) : undefined;
  const counted = countsClicks(item) || count.total > 0;
  const powered = powerUpsOfItem(item).some((p) => p.state(item));
  const isTicked = ticked?.has(item.id) ?? false;
  const heading = item.type === "heading";
  // The preview draws only what visitors get, so the row says why a block isn't there.
  const live = audienceLive(useContext(AudienceContext));
  const missing = !validateItem(item).ok
    ? "Not on your page yet"
    : ((item.type === "subscribe" || item.values.lock === "email") && !live.subscribeLive) || (item.type === "message" && !live.messages)
      ? "Not on your page"
      : null;
  const text = (
    <>
      {!ticked && <span className="sr-only">Edit {BLOCK_DEFINITIONS[item.type].label}: </span>}
      <span className="truncate text-sm font-medium" data-testid="block-label">
        {label}
      </span>
      {(!heading || missing || powered) && (
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-cl-ink-2">
          <span className="truncate">
            {missing && `${missing} · `}
            {counted ? count.text : BLOCK_DEFINITIONS[item.type].label}
            {host && ` · ${host}`}
          </span>
          <PowerUpStates item={item} />
        </span>
      )}
    </>
  );
  return (
    <li
      {...card}
      className={`group/row relative flex min-h-17 items-center gap-2 rounded-3xl border bg-cl-surface py-2 pr-2 pl-2 hover:shadow-[0_1px_8px_rgb(0_0_0/0.07)] ed-lg:pl-3.5 data-dragging:z-10 data-dragging:shadow-[0_8px_24px_rgb(0_0_0/0.16)] ${isTicked ? "border-cl-ink shadow-[inset_0_0_0_1px_var(--cl-ink)]" : edge(item, attention, selected)}`}
    >
      {insert && !disabled && !ticked && <InsertHere onClick={() => ctx.onAdd({ before: item.id })} />}
      {ticked ? (
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5">
          <Tick checked={isTicked} onChange={() => onTick(item.id)} />
          <span className="grid min-w-0 flex-1">{text}</span>
        </label>
      ) : (
        <>
          <DragHandle className={HANDLE} {...grab} />
          {hasThumbnail(item.type) ? <ThumbnailButton item={item} list={list} media={media} disabled={disabled} /> : <BlockTile item={item} />}
          {heading && renaming ? (
            <form
              className="flex min-w-0 flex-1 items-center gap-1 pl-1"
              onSubmit={(e) => {
                e.preventDefault();
                doneRenaming();
              }}
            >
              <input
                autoFocus
                aria-label="Heading text"
                value={item.values.text}
                onChange={(e) => list.update(item.id, "text", e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && doneRenaming()}
                onBlur={() => setRenaming(false)}
                className="h-10 min-w-0 flex-1 rounded-lg border border-cl-line-strong bg-cl-surface px-2.5 text-sm font-medium outline-none focus-visible:border-cl-accent focus-visible:ring-2 focus-visible:ring-cl-accent/40 max-ed-lg:h-11 max-ed-lg:text-base"
              />
              <IconCircle type="submit" Icon={Check} quiet label="Done" onMouseDown={(e) => e.preventDefault()} />
            </form>
          ) : (
            <button
              id={ctrlId(item.id, "toggle")}
              type="button"
              onClick={() => list.edit(item.id)}
              className={`grid min-h-11 min-w-0 content-center rounded-xl px-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-cl-accent ${heading ? "" : "flex-1"}`}
            >
              {text}
            </button>
          )}
          {heading && !renaming && (
            <>
              <IconCircle Icon={Pencil} quiet label={`Rename “${label}”`} disabled={disabled} onClick={() => setRenaming(true)} className="-ml-2" />
              <span className="flex-1" />
            </>
          )}
        </>
      )}
      {attention && <Attention />}
      <Visibility item={item} list={list} disabled={disabled} />
      <BlockMenu item={item} ctx={ctx} />
    </li>
  );
}

/** The round checkbox that stands where a row's tile was while several are selected. */
function Tick({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <span className="relative mx-2 grid size-5.5 shrink-0 place-items-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="absolute inset-0 m-0 size-full appearance-none rounded-full border-[1.5px] border-cl-line-strong outline-none checked:border-cl-ink checked:bg-cl-ink focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2 forced-colors:appearance-auto"
      />
      <Check className={`pointer-events-none relative size-3.5 text-cl-surface forced-colors:hidden ${checked ? "" : "hidden"}`} aria-hidden="true" />
    </span>
  );
}

/** A card's other actions. Each one that moves focus itself keeps the menu from taking it back. */
function BlockMenu({ item, ctx }: { item: EditableItem; ctx: RowContext }) {
  const { list, disabled } = ctx;
  const label = itemLabel(item);
  const ownFocus = useRef(false);
  const moving = (run: () => void) => () => {
    ownFocus.current = true;
    run();
  };
  const isCollection = item.type === "collection";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconCircle id={ctrlId(item.id, "menu")} Icon={MoreVertical} quiet label={`More actions for “${label}”`} disabled={disabled} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={4}
        className="min-w-44 rounded-2xl p-1.5"
        onCloseAutoFocus={(e) => {
          if (!ownFocus.current) return;
          ownFocus.current = false;
          e.preventDefault();
          list.settleFocus();
        }}
      >
        <DropdownMenuItem className={menuRow} onSelect={moving(() => (isCollection ? list.focus(blockFieldId(item.id, "title")) : list.edit(item.id)))}>
          <Pencil aria-hidden="true" />
          {isCollection ? "Edit title" : "Edit"}
        </DropdownMenuItem>
        {isCollection && (
          <DropdownMenuItem className={menuRow} onSelect={moving(() => list.edit(item.id, { tab: "powerups" }))}>
            <Zap aria-hidden="true" />
            Power-ups
          </DropdownMenuItem>
        )}
        {(item.type === "link" || item.type === "presave" || item.type === "product" || isCollection) && (
          <DropdownMenuItem className={menuRow} onSelect={moving(() => ctx.onShare(item))}>
            <Share aria-hidden="true" />
            Share
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className={menuRow} onSelect={() => list.setVisible([item.id], !item.visible)}>
          {item.visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          {item.visible ? "Hide from page" : "Show on page"}
        </DropdownMenuItem>
        <MoveMenu item={item} list={list} shop={ctx.shop} />
        {!isCollection && item.type !== "product" && (
          <DropdownMenuItem className={menuRow} disabled={list.items.length >= MAX_BLOCKS} onSelect={moving(() => list.duplicate(item.id))}>
            <Copy aria-hidden="true" />
            Duplicate
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {isCollection ? (
          <DropdownMenuItem className={menuRow} variant="destructive" onSelect={moving(() => ctx.onDeleteCollection(item))}>
            <Trash aria-hidden="true" />
            Delete collection
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem className={menuRow} onSelect={moving(() => list.archive([item.id]))}>
            <Archive aria-hidden="true" />
            Archive
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const bar = "rounded-[0.1875rem] bg-cl-line-strong/70";
const LAYOUT_ART: Record<(typeof COLLECTION_LAYOUTS)[number], { label: string; art: ReactNode }> = {
  list: {
    label: "Stack",
    art: (
      <span className="grid w-8 gap-0.75">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`h-1.25 ${bar}`} />
        ))}
      </span>
    ),
  },
  grid: {
    label: "Grid",
    art: (
      <span className="grid grid-cols-2 gap-0.75">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`h-2.5 w-3.5 ${bar}`} />
        ))}
      </span>
    ),
  },
  carousel: {
    label: "Carousel",
    art: (
      <span className="flex items-center gap-0.75">
        <span className={`h-4 w-2 ${bar}`} />
        <span className={`h-5 w-4.5 ${bar}`} />
        <span className={`h-4 w-2 ${bar}`} />
      </span>
    ),
  },
  showcase: {
    label: "Showcase",
    art: (
      <span className="grid w-9 gap-0.75">
        <span className={`h-3 ${bar}`} />
        <span className="grid grid-cols-2 gap-0.75">
          <span className={`h-2 ${bar}`} />
          <span className={`h-2 ${bar}`} />
        </span>
      </span>
    ),
  },
};

/** The List / Grid / Carousel / Showcase choice, for a collection and for the shop. */
export function LayoutPicker({ name, value, disabled, onChange }: { name: string; value: string; disabled: boolean; onChange: (layout: (typeof COLLECTION_LAYOUTS)[number]) => void }) {
  return (
    <fieldset disabled={disabled} className="grid grid-cols-4 gap-2.5">
      <legend className="sr-only">Layout</legend>
      {COLLECTION_LAYOUTS.map((id) => (
        <label key={id} className={`${CARD_CHOICE} grid h-15 content-center justify-items-center gap-1 text-xs`}>
          <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} className="peer sr-only" />
          <span className="grid h-6 origin-bottom scale-85 place-items-center" aria-hidden="true">
            {LAYOUT_ART[id].art}
          </span>
          <span className="peer-checked:font-semibold">{LAYOUT_ART[id].label}</span>
          <Check className="absolute top-1.5 right-1.5 hidden size-3 peer-checked:block" aria-hidden="true" />
        </label>
      ))}
    </fieldset>
  );
}

/** A collection: its title, its layout, and the links in it. */
export function CollectionCard({ item, ctx, insert }: { item: EditableItem; ctx: RowContext; insert: boolean }) {
  const { list, disabled, ticked, onAdd } = ctx;
  const { grab, selected, label, card } = useCard(item, ctx);
  const { fields, message, attention } = list.errorsFor(item);
  // A schedule or rule problem is fixed under Power-ups, but said here too.
  const problem = fields.title ?? message ?? Object.values(fields).find(Boolean);
  const [closed, setClosed] = useState(false);
  const { setNodeRef: setDropNode, isOver } = useDroppable({ id: dropId(item.id), disabled: closed });
  const links = list.inContainer(item.id);
  const titleId = blockFieldId(item.id, "title");
  const bodyId = `blk-${item.id}-links`;
  const full = list.items.length >= MAX_BLOCKS;
  return (
    <li
      {...card}
      className={`group/row relative rounded-3xl border bg-cl-surface data-dragging:z-10 data-dragging:shadow-[0_8px_24px_rgb(0_0_0/0.16)] ${edge(item, attention, selected)}`}
    >
      {insert && !disabled && !ticked && <InsertHere onClick={() => onAdd({ before: item.id })} />}
      <div className="relative flex min-h-15 items-center gap-2 py-2 pr-2 pl-2 ed-lg:pl-4.5">
        {!ticked && <DragHandle className={HANDLE} {...grab} />}
        <FolderClosed className={`size-4.5 shrink-0 ${ticked ? "max-ed-lg:ml-2" : ""}`} aria-hidden="true" />
        <input
          id={titleId}
          aria-label={`Title of collection “${label}”`}
          placeholder="Add collection title"
          maxLength={100}
          autoComplete="off"
          disabled={disabled}
          value={item.values.title}
          onChange={(e) => list.update(item.id, "title", e.target.value)}
          onBlur={() => list.touch(item.id, "title")}
          aria-invalid={fields.title ? true : undefined}
          aria-describedby={fields.title ? `${titleId}-error` : undefined}
          className="h-10 min-w-0 flex-1 truncate rounded-lg bg-transparent px-1.5 text-sm font-semibold outline-none placeholder:font-medium placeholder:text-cl-ink-2 hover:bg-cl-inset focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-cl-accent disabled:cursor-not-allowed max-ed-lg:h-11 max-ed-lg:text-base"
        />
        <span className="flex gap-1.5 text-cl-ink-2">
          <PowerUpStates item={item} />
        </span>
        {attention && <Attention />}
        {!ticked && (
          <>
            <Visibility item={item} list={list} disabled={disabled} />
            <IconCircle Icon={Plus} quiet label={`Add to “${label}”`} disabled={disabled || full} onClick={() => onAdd({ collection: item.id })} className="max-ed-md:hidden" />
          </>
        )}
        <IconCircle
          id={ctrlId(item.id, "toggle")}
          Icon={ChevronDown}
          quiet
          label={`Items in “${label}”`}
          aria-expanded={!closed}
          aria-controls={bodyId}
          onClick={() => setClosed(!closed)}
          className={closed ? "" : "*:rotate-180"}
        />
        <BlockMenu item={item} ctx={ctx} />
      </div>
      {problem && (
        <p id={`${titleId}-error`} className="px-5 pb-2 text-xs text-cl-danger" data-testid="block-error">
          {problem}
        </p>
      )}
      <div id={bodyId} hidden={closed} className="grid grid-cols-1 gap-4 px-3.5 pb-4">
        <LayoutPicker name={`layout-${item.id}`} value={item.values.layout} disabled={disabled} onChange={(id) => list.update(item.id, "layout", id)} />
        {item.values.layout === "list" && links.some((l) => l.type === "music") && (
          <fieldset disabled={disabled} className="min-w-0">
            <legend className="sr-only">Songs in “{label}”</legend>
            <LayoutChoice item={item} choices={SONG_CHOICES} value={item.values.size || "compact"} onChange={(v) => list.update(item.id, "size", v)} title="Song size" />
          </fieldset>
        )}
        <div ref={setDropNode} className={`grid grid-cols-1 gap-3 rounded-2xl ${isOver ? "outline-2 outline-offset-4 outline-cl-accent outline-dashed" : ""}`}>
          <SortableContext items={links.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            {links.length > 0 ? (
              <ol className="grid grid-cols-1 gap-3" aria-label={`Items in “${label}”, in page order`}>
                {links.map((link) => (
                  <BlockRow key={link.id} item={link} ctx={ctx} />
                ))}
              </ol>
            ) : (
              <p className="grid min-h-15 place-items-center rounded-2xl border border-dashed border-cl-line-strong px-4 text-center text-xs text-cl-ink-2">Add or drag links and songs here</p>
            )}
          </SortableContext>
        </div>
        {!ticked && (
          <button
            type="button"
            disabled={disabled || full}
            onClick={() => onAdd({ collection: item.id })}
            className="flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-cl-inset px-3.5 text-sm font-medium outline-none hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent disabled:cursor-not-allowed disabled:opacity-50 max-ed-lg:min-h-11"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add <span className="sr-only">a link or song to “{label}”</span>
          </button>
        )}
      </div>
    </li>
  );
}
