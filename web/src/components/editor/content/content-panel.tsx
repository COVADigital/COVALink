"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Archive, ArchiveRestore, FolderPlus, Link2, ListChecks, Plus, Trash, Undo2, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { BLOCK_DEFINITIONS, type EditableBlockType } from "@/features/blocks/definitions";
import { MAX_BLOCKS } from "@/features/blocks/input";
import type { ShopSettings } from "@/features/profiles/document";
import type { BlockEditorProps } from "../block-editors";
import { collectionOf, inLinks, isCollectable, itemLabel, SHOP_CONTAINER, type EditableItem } from "../block-items";
import { ctrlId, type BlockListState } from "../use-block-list";
import { AddDialog } from "./add-dialog";
import { BlockDetail } from "./block-detail";
import { FooterCard } from "./power-ups";
import { ProfileSummary, type HeaderFields } from "./profile-summary";
import { BlockRow, CollectionCard, dropId, type RowContext } from "./rows";
import { ShareLink } from "./share";
import { ContentTabs, ShopTab, type ContentTab } from "./shop-tab";
import { BlockTile } from "./thumbnail";
import type { PanelProfile } from "./types";
import { ConfirmDialog, IconCircle, PanelHeader, PILL_INK, PILL_LINE, PILL_QUIET } from "./ui";

export interface ContentPanelProps {
  list: BlockListState;
  disabled: boolean;
  media: NonNullable<BlockEditorProps["media"]>;
  profile: PanelProfile;
  header: HeaderFields;
  branding: boolean;
  onBranding: (on: boolean) => void;
  /** Kinds of block the Add dialog suggests first. */
  suggested: readonly EditableBlockType[];
  /** Opens with the Add dialog showing. */
  startAdding?: boolean;
  /** Links or Shop. Held by the editor, whose preview follows it. */
  tab: ContentTab;
  onTab: (tab: ContentTab) => void;
  shop: ShopSettings;
  onShop: (patch: Partial<ShopSettings>) => void;
}

/**
 * The Content section: the page's blocks in order, one block's settings, or
 * the archive. Dragging is an extra: the Move menu does everything it does,
 * and every move is announced.
 */
export function ContentPanel({ startAdding, ...props }: ContentPanelProps) {
  const { list, disabled, media, profile } = props;
  const [adding, setAdding] = useState<Adding>(startAdding && !disabled && list.items.length < MAX_BLOCKS ? {} : null);
  const [archive, setArchive] = useState(false);
  const item = list.open && list.items.find((i) => i.id === list.open?.id);
  return (
    <section aria-label="Blocks" className="min-w-0">
      {item && list.open ? (
        <BlockDetail key={item.id} item={item} open={list.open} list={list} disabled={disabled} media={media} profile={profile} onBack={() => {
            // Opened from a problem in the archive: go back there.
            setArchive(Boolean(item.archived));
            list.close();
          }} />
      ) : archive ? (
        <ArchiveView list={list} disabled={disabled} onBack={() => setArchive(false)} />
      ) : (
        <ListView {...props} adding={adding} setAdding={setAdding} onArchive={() => setArchive(true)} />
      )}
      {list.undo && <UndoToast key={list.undo.key} text={list.undo.text} disabled={disabled} onUndo={list.takeBack} onClose={list.dismissUndo} />}
      <p role="status" aria-live="polite" className="sr-only" data-testid="blocks-announcer">
        {list.announcement}
      </p>
    </section>
  );
}

/** A dialog opened from a card's menu gives focus back to it. Once the card is gone, the list has put focus elsewhere. */
const focusMenu = (item: EditableItem) => (e: Event) => {
  e.preventDefault();
  document.getElementById(ctrlId(item.id, "menu"))?.focus();
};

/** What a collection's own + offers. */
const IN_COLLECTIONS = ["link", "music"] as const;

/** Where the block being chosen goes, or null when the Add dialog is closed. */
type Adding = { before?: string; collection?: string } | null;

function ListView({
  list,
  disabled,
  media,
  profile,
  header,
  branding,
  onBranding,
  onArchive,
  suggested,
  adding,
  setAdding,
  tab,
  onTab,
  shop,
  onShop,
}: Omit<ContentPanelProps, "startAdding"> & { onArchive: () => void; adding: Adding; setAdding: (next: Adding) => void }) {
  const [ticked, setTicked] = useState<ReadonlySet<string> | null>(null);
  const [sharing, setSharing] = useState<EditableItem | null>(null);
  const [deleting, setDeleting] = useState<EditableItem | null>(null);
  const top = list.inContainer("");
  const full = list.items.length >= MAX_BLOCKS;
  const ctx: RowContext = {
    list,
    disabled,
    media,
    profile,
    ticked,
    onTick: (id) => setTicked((t) => (t?.has(id) ? new Set([...t].filter((x) => x !== id)) : new Set([...(t ?? []), id]))),
    onShare: setSharing,
    onDeleteCollection: setDeleting,
    onAdd: setAdding,
  };
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 pb-8 ed-lg:gap-5">
      <PanelHeader title="Content">
        {/* One button, so focus stays on it. Several blocks are chosen on Links only. */}
        {tab === "links" && (
          <IconCircle
            id="select-blocks"
            Icon={ticked ? X : ListChecks}
            label={ticked ? "Stop selecting" : "Select several blocks"}
            disabled={!ticked && (disabled || list.items.every((i) => i.archived || !inLinks(i)))}
            onClick={() => setTicked(ticked ? null : new Set())}
          />
        )}
        {!ticked && <IconCircle Icon={Archive} label={`Archive, ${list.archived.length} ${list.archived.length === 1 ? "block" : "blocks"}`} onClick={onArchive} />}
      </PanelHeader>

      <ProfileSummary header={header} list={list} media={media} disabled={disabled} />
      <ContentTabs
        tab={tab}
        onTab={(next) => {
          setTicked(null);
          onTab(next);
        }}
      />

      {list.listErrors.length > 0 && (
        <ul className="grid gap-1 rounded-2xl border border-cl-danger/40 bg-cl-danger-wash px-4 py-3 text-sm text-cl-danger" data-testid="block-list-errors">
          {list.listErrors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}

      {tab === "shop" ? (
        <ShopTab ctx={{ ...ctx, shop: true }} shop={shop} onShop={onShop} full={full}>
          <SortableBlocks top={list.inContainer(SHOP_CONTAINER)} ctx={{ ...ctx, shop: true }} label="Products, in shop order" testId="product-list" />
        </ShopTab>
      ) : (
        <div role="tabpanel" id="content-panel-links" aria-labelledby="content-tab-links" className="grid gap-4 ed-lg:gap-5">
          <div className="grid gap-2 ed-md:grid-cols-2">
            <button type="button" className={`${PILL_QUIET} max-ed-md:order-2`} disabled={disabled || full} aria-describedby={full ? "blocks-full" : undefined} onClick={() => list.add("collection")}>
              <FolderPlus aria-hidden="true" />
              Add collection
            </button>
            <button id="add-block" type="button" className={PILL_INK} disabled={disabled || full} aria-describedby={full ? "blocks-full" : undefined} onClick={() => setAdding({})}>
              <Plus aria-hidden="true" />
              Add
            </button>
          </div>
          {top.length === 0 ? (
            <div className="grid justify-items-center gap-2 rounded-3xl border border-dashed border-cl-line-strong px-6 py-12 text-center" data-testid="blocks-empty">
              <span className="grid size-14 place-items-center rounded-2xl bg-cl-inset" aria-hidden="true">
                <Link2 className="size-6" />
              </span>
              <p className="mt-2 text-base font-semibold">No blocks yet</p>
              <p className="max-w-64 text-sm text-cl-ink-2">Choose Add, or paste an address there, to put your first link on the page.</p>
            </div>
          ) : (
            <SortableBlocks top={top} ctx={ctx} label="Blocks, in page order" testId="block-list" />
          )}
        </div>
      )}

      {full && <p id="blocks-full" className="text-xs text-cl-ink-2">You&apos;ve reached the limit of {MAX_BLOCKS} blocks, archived ones included.</p>}
      {tab === "links" && (
        <div className="mt-1 border-t border-cl-line pt-6">
          <FooterCard on={branding} onChange={onBranding} disabled={disabled} />
        </div>
      )}
      {ticked && (
        <BulkActions
          list={list}
          ticked={ticked}
          disabled={disabled}
          onDone={() => {
            setTicked(null);
            list.focus("select-blocks");
          }}
        />
      )}

      {adding && <AddDialog media={media} suggested={suggested} only={adding.collection ? IN_COLLECTIONS : undefined} onClose={() => setAdding(null)} onAdd={({ type, values }) => list.add(type, { ...adding, values })} />}
      {sharing && <ShareLink item={sharing} profile={profile} onClose={() => setSharing(null)} onCloseAutoFocus={focusMenu(sharing)} />}
      {deleting && (
        <ConfirmDialog
          title="Delete collection"
          text={`“${itemLabel(deleting)}” is removed, and what’s in it moves to the archive, where you can restore it.`}
          action="Delete collection"
          onConfirm={() => list.removeCollection(deleting.id)}
          onClose={() => setDeleting(null)}
          onCloseAutoFocus={focusMenu(deleting)}
        />
      )}
    </div>
  );
}

/** The blocks in page order (or the products in shop order). One drag area, so links can move into and out of collections. */
function SortableBlocks({ top, ctx, label, testId }: { top: EditableItem[]; ctx: RowContext; label: string; testId: string }) {
  const { list } = ctx;
  const dndId = useId();
  const find = (id: string | number) => list.items.find((i) => i.id === String(id));
  const shop = Boolean(ctx.shop);
  const containerOf = (id: string | number) => {
    const item = find(id);
    return shop ? SHOP_CONTAINER : item ? collectionOf(item, list.items) : "";
  };
  // Where a block belongs when it isn't over a collection: the top of the page, or the shop's own list.
  const home = shop ? SHOP_CONTAINER : "";
  const sameList = (a: string | number, b: string | number) => !String(b).startsWith("drop-") && containerOf(a) === containerOf(b);

  // Arrow keys step through the list the block is in, never into a collection's links on the way.
  const keyboard: KeyboardCoordinateGetter = (event, args) => {
    const all = args.context.droppableContainers;
    const near = { get: (id: string) => all.get(id), getEnabled: () => all.getEnabled().filter((c) => sameList(args.active, c.id)) };
    return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: near as typeof all } });
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboard }),
  );
  const collide: CollisionDetection = (args) => {
    const id = args.active.id;
    const only = (test: (id: string) => boolean) => ({ ...args, droppableContainers: args.droppableContainers.filter((c) => test(String(c.id))) });
    if (!args.pointerCoordinates) return closestCenter(only((c) => sameList(id, c)));
    const dragged = find(id);
    if (!shop && dragged && isCollectable(dragged.type)) {
      const [over] = pointerWithin(only((c) => c.startsWith("drop-")));
      if (over) {
        const links = closestCenter(only((c) => !c.startsWith("drop-") && dropId(containerOf(c)) === over.id));
        return links.length ? links : [over];
      }
    }
    return closestCenter(only((c) => !c.startsWith("drop-") && containerOf(c) === home));
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const id = String(active.id);
    const target = String(over.id);
    if (target.startsWith("drop-")) return list.moveTo([id], target.slice("drop-".length));
    const container = containerOf(target);
    if (container === containerOf(id)) {
      const around = list.inContainer(container);
      return list.move(
        id,
        around.findIndex((i) => i.id === target),
        "drag",
        shop ? SHOP_CONTAINER : undefined,
      );
    }
    // Below the middle of the block it's over, the link goes after that block.
    const dropped = active.rect.current.translated;
    const after = dropped && dropped.top + dropped.height / 2 > over.rect.top + over.rect.height / 2;
    const around = list.inContainer(container);
    list.moveTo([id], container, after ? around[around.findIndex((i) => i.id === target) + 1]?.id : target);
  }

  const name = (id: string | number) => {
    const i = find(id);
    return i ? `“${itemLabel(i)}”` : "block";
  };
  const where = (id: string | number) => {
    if (String(id).startsWith("drop-")) return `in ${name(String(id).slice("drop-".length))}`;
    const container = containerOf(id);
    const around = list.inContainer(container);
    return `position ${around.findIndex((i) => i.id === id) + 1} of ${around.length}${container && container !== SHOP_CONTAINER ? ` in ${name(container)}` : ""}`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}, ${where(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${name(active.id)} is over ${where(over.id)}.` : `${name(active.id)} is not over a position.`),
    onDragEnd: ({ active, over }) => (over ? `Dropped ${name(active.id)} ${String(over.id).startsWith("drop-") ? "" : "at "}${where(over.id)}.` : `Dropped ${name(active.id)}.`),
    onDragCancel: ({ active }) => `Cancelled. ${name(active.id)} stays at ${where(active.id)}.`,
  };

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={collide}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "To reorder with the keyboard, press Space to pick up this block, use the arrow keys to move it, then press Space to drop it or Escape to cancel. More actions, Move does the same, and moves items into and out of collections.",
        },
      }}
    >
      <SortableContext items={top.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ol className="grid grid-cols-1 gap-4 ed-lg:mt-2.5" aria-label={label} data-testid={testId}>
          {top.map((item) =>
            item.type === "collection" ? <CollectionCard key={item.id} item={item} ctx={ctx} insert /> : <BlockRow key={item.id} item={item} ctx={ctx} insert={!shop} />,
          )}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

/** What can be done to the ticked blocks. */
function BulkActions({ list, ticked, disabled, onDone }: { list: BlockListState; ticked: ReadonlySet<string>; disabled: boolean; onDone: () => void }) {
  const group = list.items.filter((i) => ticked.has(i.id));
  const links = group.filter((i) => isCollectable(i.type));
  const ids = group.map((i) => i.id);
  const collections = list.inContainer("").filter((i) => i.type === "collection");
  const off = disabled || group.length === 0;
  const anyShown = group.some((i) => i.visible);
  const run = (work: () => void) => () => {
    work();
    onDone();
  };
  return (
    <div className="sticky bottom-3 z-20 grid gap-2 rounded-3xl border border-cl-line bg-cl-surface p-3 shadow-[0_8px_32px_rgb(0_0_0/0.16)] max-ed-lg:bottom-20" role="group" aria-label="Actions for the selected blocks">
      <p role="status" className="px-1 text-sm">
        {group.length === 0 ? "Tick the blocks to change." : `${group.length} selected`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PILL_LINE} disabled={off} onClick={run(() => list.setVisible(ids, !anyShown))}>
          {anyShown || group.length === 0 ? "Hide" : "Show"}
        </button>
        {collections.length > 0 && (
          <select
            aria-label="Move the selected items"
            value=""
            disabled={disabled || links.length === 0}
            onChange={(e) =>
              run(() =>
                list.moveTo(
                  links.map((i) => i.id),
                  e.target.value === "out" ? "" : e.target.value,
                ),
              )()
            }
            className={`${PILL_LINE} max-w-56`}
          >
            <option value="" disabled>
              Move items to…
            </option>
            <option value="out">Out of collections</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {itemLabel(c)}
              </option>
            ))}
          </select>
        )}
        <button type="button" className={PILL_LINE} disabled={off} onClick={run(() => list.archive(ids))}>
          <Archive aria-hidden="true" />
          Archive
        </button>
      </div>
    </div>
  );
}

/** Blocks set aside. Only here can a block be deleted for good. */
function ArchiveView({ list, disabled, onBack }: { list: BlockListState; disabled: boolean; onBack: () => void }) {
  const [deleting, setDeleting] = useState<EditableItem | null>(null);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 pb-8 ed-lg:gap-5">
      <PanelHeader title="Archive" back={{ id: "archive-back", label: "Back to your content", onClick: onBack }} />
      <p className="text-sm text-cl-ink-2">Archived blocks aren&apos;t on your page. Restore one to put it back where it was.</p>
      {list.archived.length === 0 ? (
        <div className="grid justify-items-center gap-2 rounded-3xl border border-dashed border-cl-line-strong px-6 py-12 text-center">
          <Archive className="size-6 text-cl-ink-2" aria-hidden="true" />
          <p className="font-semibold">Nothing archived</p>
          <p className="max-w-64 text-sm text-cl-ink-2">Archive a block from its menu to keep it without showing it.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4" aria-label="Archived blocks">
          {list.archived.map((item) => {
            const label = itemLabel(item);
            return (
              <li key={item.id} className="flex min-h-17 items-center gap-3 rounded-3xl border border-cl-line py-2 pr-3 pl-4" data-testid="archived-block" data-block-id={item.id}>
                <BlockTile item={item} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm font-medium">{label}</span>
                  <span className="text-xs text-cl-ink-2">{BLOCK_DEFINITIONS[item.type].label}</span>
                </span>
                {list.errorsFor(item).attention && (
                  <button type="button" className={`${PILL_LINE} border-cl-danger text-cl-danger`} onClick={() => list.edit(item.id)}>
                    Needs attention<span className="sr-only">: edit “{label}”</span>
                  </button>
                )}
                <button type="button" className={PILL_LINE} disabled={disabled} onClick={() => list.restore([item.id])}>
                  <ArchiveRestore aria-hidden="true" />
                  Restore<span className="sr-only"> “{label}”</span>
                </button>
                <IconCircle id={ctrlId(item.id, "menu")} Icon={Trash} quiet label={`Delete “${label}” permanently`} disabled={disabled} onClick={() => setDeleting(item)} />
              </li>
            );
          })}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete for good"
          text={`“${itemLabel(deleting)}” leaves your draft once you save. Its past clicks stay in Insights.`}
          action="Delete"
          cancel="Keep it"
          onConfirm={() => list.remove(deleting.id)}
          onClose={() => setDeleting(null)}
          onCloseAutoFocus={focusMenu(deleting)}
        />
      )}
    </div>
  );
}

const UNDO_MS = 10_000;

/** Offers to take back the last archive or collection deletion. The archive still has the blocks afterwards. */
function UndoToast({ text, disabled, onUndo, onClose }: { text: string; disabled: boolean; onUndo: () => void; onClose: (button?: boolean) => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => onClose(), UNDO_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onClose` is new on every render; only holding restarts the wait
  }, [held]);
  return (
    <div
      role="group"
      aria-label={text}
      data-testid="undo-toast"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="fixed top-3 left-1/2 z-40 max-ed-lg:top-auto max-ed-lg:bottom-[calc(env(safe-area-inset-bottom)+5rem)] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-cl-line bg-cl-surface py-1.5 pr-1.5 pl-5 text-sm shadow-[0_8px_32px_rgb(0_0_0/0.16)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2"
    >
      <span className="truncate">{text}</span>
      <button id="undo" type="button" className={`${PILL_QUIET} px-3`} disabled={disabled} onClick={onUndo}>
        <Undo2 aria-hidden="true" />
        Undo
      </button>
      <IconCircle Icon={X} quiet label="Dismiss" onClick={() => onClose(true)} />
    </div>
  );
}
