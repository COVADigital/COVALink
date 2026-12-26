"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Block } from "@/features/blocks/block";
import { arrange } from "@/features/profiles/page-types";
import { presaveScreen, type PreSaveTab } from "@/features/blocks/presave";
import { BLOCK_DEFINITIONS, MAX_PRODUCT_PHOTOS, MAX_SOCIAL_ITEMS, type EditableBlockType } from "@/features/blocks/definitions";
import { MAX_BLOCKS } from "@/features/blocks/input";
import type { BlockListErrors } from "@/lib/errors";
import { blockFieldId, FIRST_FIELD, photoControlId, rowControlId } from "./block-editors";
import {
  collectionOf,
  createItem,
  inLinks,
  isCollectable,
  SHOP_CONTAINER,
  duplicateItem,
  imageSources,
  itemLabel,
  moveItem,
  newBlockId,
  newServiceRow,
  newSocialRow,
  playerOptions,
  putBack,
  rowLabel,
  serializeItems,
  setAside,
  toBlockInput,
  toEditorItems,
  toViewBlocks,
  validateItem,
  type EditableItem,
  type FieldValues,
  type ImageSizes,
  type ItemValidation,
  type LoadedBlock,
  type ProductPhotoInput,
  type RuleInput,
  type ServiceRow,
  type SocialRow,
} from "./block-items";
import { serviceKey, serviceName } from "@/features/blocks/presave";
import { MAX_PRESAVE_SERVICES } from "@/features/blocks/presave-services";

/** Stable ids of a block's controls, so focus can be restored after a re-render. */
export const ctrlId = (blockId: string, control: "toggle" | "menu" | "back") => `blk-${blockId}-${control}`;

export type LinkTab = "details" | "powerups" | "insights";
export type PowerUp = "schedule" | "animate" | "prioritize" | "rules" | "lock";
export type { PreSaveTab };
/** `sub` is a power-up's screen, or "presave": the pre-save details screen, whose own tab is `screen`. */
export type OpenBlock = { id: string; tab: LinkTab; sub?: PowerUp | "presave"; screen?: PreSaveTab };

/** Where a link's or pre-save's field is edited. */
function placeOf(type: EditableBlockType, field: string | undefined): { tab: LinkTab; sub?: OpenBlock["sub"]; screen?: PreSaveTab } {
  // A link has a thumbnail too, on its own first tab.
  const screen = field && type === "presave" ? presaveScreen(field) : undefined;
  if (screen) return { tab: "details", sub: "presave", screen };
  const sub: PowerUp | undefined = !field
    ? undefined
    : /^(show|hide)At/.test(field)
      ? "schedule"
      : field.startsWith("lock")
        ? "lock"
        : field.startsWith("rules")
          ? "rules"
          : field === "priority"
            ? "prioritize"
            : field === "animation"
              ? "animate"
              : undefined;
  return sub ? { tab: "powerups", sub } : { tab: "details" };
}

type ItemErrors = { message?: string; fields?: Record<string, string[]> };

/** Server block errors by the items that were sent (by id, else by position). */
function serverErrors(errors: BlockListErrors, sent: readonly EditableItem[]) {
  const byId: Record<string, ItemErrors> = {};
  const list = [...errors.list];
  for (const e of errors.items) {
    const id = e.id ?? sent[e.index]?.id;
    if (id) byId[id] = { message: e.message, fields: e.fields };
    else if (e.message) list.push(e.message);
  }
  return { list, byId };
}

/**
 * State and operations for the block list; owned by the profile editor.
 * `kept` reopens an unfinished draft: its blocks as they were sent, with the
 * problems reported when it was saved.
 */
export function useBlockList(initial: readonly Block[], kept?: { blocks?: readonly LoadedBlock[]; errors?: BlockListErrors; sizes?: ImageSizes }) {
  const [items, setItems] = useState<EditableItem[]>(() => toEditorItems(kept?.blocks ?? initial, kept?.sizes));
  // The items as last saved: what "unsaved changes" compares with and what leaving without saving restores.
  const [savedItems, setSavedItems] = useState(items);
  const saved = useMemo(() => serializeItems(savedItems), [savedItems]);
  // The block whose settings fill the panel, and where in them the editor is.
  const [open, setOpen] = useState<OpenBlock | null>(null);
  // The last change that can be taken back, and what it did.
  const [undo, setUndo] = useState<{ key: string; text: string; restore: (items: EditableItem[]) => EditableItem[] } | null>(null);
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [submitted, setSubmitted] = useState(kept !== undefined);
  // Schedule fields holding half a date and time, as `id:field`. Kept here because their screen unmounts.
  const [halfDates, setHalfDates] = useState<ReadonlySet<string>>(() => new Set());
  const isHalfDate = (id: string, field: string) => halfDates.has(`${id}:${field}`);
  const halfField = (id: string) => ["showAt", "hideAt"].find((field) => isHalfDate(id, field));
  const [server, setServer] = useState<{ list: string[]; byId: Record<string, ItemErrors> }>(() =>
    kept?.errors ? serverErrors(kept.errors, items) : { list: [], byId: {} },
  );
  const [announcement, setAnnouncement] = useState("");
  /** Announces a message; repeating one changes it invisibly, or it wouldn't be read again. */
  const say = (text: string) => setAnnouncement((last) => (last === text ? `${text}\u00a0` : text));
  // The block being worked on; the editor marks it in the preview.
  const [selected, setSelected] = useState<string | null>(null);
  const pendingFocus = useRef<string[] | null>(null);
  const focusTries = useRef(0);

  const settleFocus = () => {
    const ids = pendingFocus.current;
    if (!ids) return;
    pendingFocus.current = null;
    for (const id of ids) {
      const el = document.getElementById(id) as HTMLButtonElement | null;
      if (!el || el.disabled) continue;
      focusTries.current = 0;
      // Disabled only by the editor's fieldset while a request is in flight: focus it once that ends.
      if (el.matches(":disabled")) pendingFocus.current = ids;
      else {
        el.focus();
        // A menu that is still closing takes focus back; it asks again once it has closed.
        if (document.activeElement !== el) pendingFocus.current = ids;
      }
      return;
    }
    // None of them is on the page yet (the panel holding them mounts a commit later): ask again, a few times at most.
    if (focusTries.current++ < 3) pendingFocus.current = ids;
    else focusTries.current = 0;
  };
  // Runs after every commit: move focus once the element it targets exists.
  useEffect(settleFocus);

  const validations = useMemo(() => {
    const m = new Map<string, ItemValidation>();
    for (const i of items) m.set(i.id, validateItem(i));
    return m;
  }, [items]);
  const viewBlocks = useMemo(() => toViewBlocks(items), [items]);
  const dirty = useMemo(() => serializeItems(items) !== saved, [items, saved]);
  const images = useMemo(() => imageSources(items), [items]);

  const focus = (...ids: string[]) => {
    pendingFocus.current = ids;
    focusTries.current = 0;
  };
  const change = (ids: readonly string[], fn: (item: EditableItem) => EditableItem) =>
    setItems((xs) => xs.map((i) => (ids.includes(i.id) ? fn(i) : i)));
  // The Shop tab lists every product; the Links list holds everything else, and the products shown on Home.
  const inContainer = (container: string) =>
    items.filter((i) => !i.archived && (container === SHOP_CONTAINER ? i.type === "product" : inLinks(i) && collectionOf(i, items) === container));
  const place = (item: EditableItem) => {
    const collection = items.find((i) => i.id === collectionOf(item, items));
    return collection ? ` in “${itemLabel(collection)}”` : "";
  };
  /** Opens a block's settings where `field` is, and focuses it. */
  function openAt(item: EditableItem, field?: string) {
    const at = placeOf(item.type, field);
    // A collection is edited in the list; only its power-ups have a screen.
    if (item.type === "collection" && !at.sub) setOpen(null);
    else setOpen({ id: item.id, ...at });
    setSelected(item.id);
    focus(...(field ? [blockFieldId(item.id, field)] : []), ctrlId(item.id, "back"), ctrlId(item.id, "toggle"));
  }
  /** Names for a group of blocks in messages: one by its label, more by number. */
  const named = (group: readonly EditableItem[]) => (group.length === 1 ? `“${itemLabel(group[0])}”` : `${group.length} blocks`);
  const clearServer = (id: string) =>
    setServer((s) => {
      if (!s.byId[id]) return s;
      const byId = { ...s.byId };
      delete byId[id];
      return { ...s, byId };
    });

  function load(blocks: readonly Block[]) {
    const next = toEditorItems(blocks);
    setItems(next);
    setSavedItems(next);
    setSubmitted(false);
    setTouched(new Set());
    setHalfDates(new Set());
    setServer({ list: [], byId: {} });
    setUndo(null);
    setOpen((o) => (o && next.some((i) => i.id === o.id) ? o : null));
  }

  return {
    items,
    /** Blocks at the top level, or in a collection, in order. Archived ones are only in `archived`. */
    inContainer,
    archived: items.filter((i) => i.archived),
    open,
    undo,
    viewBlocks,
    dirty,
    announcement,
    selected,
    /** Uploaded images chosen in image blocks, saved or not. */
    images,
    listErrors: server.list,
    toInput: () => toBlockInput(items),
    /** After a successful save/publish/discard: adopt the server's canonical blocks. */
    load,
    /** After an unfinished draft was saved: the items sent are the saved ones, exactly as typed. */
    markSaved: (sent: EditableItem[]) => setSavedItems(sent),
    /** Drops unsaved edits, going back to the items as last saved. */
    revert() {
      setItems(savedItems);
      setHalfDates(new Set());
      setUndo(null);
      setOpen((o) => (o && savedItems.some((i) => i.id === o.id) ? o : null));
    },

    errorsFor(item: EditableItem): { message?: string; fields: Record<string, string | undefined>; attention: boolean } {
      const s = server.byId[item.id];
      const v = validations.get(item.id);
      const fields: Record<string, string | undefined> = {};
      const clientFields = v && !v.ok ? v.fields : {};
      for (const f of new Set([...Object.keys(clientFields), ...Object.keys(s?.fields ?? {})])) {
        fields[f] = s?.fields?.[f]?.[0] ?? (submitted || touched.has(`${item.id}:${f}`) ? clientFields[f]?.[0] : undefined);
      }
      const clientInvalid = !!v && !v.ok;
      for (const f of ["showAt", "hideAt"]) if (isHalfDate(item.id, f) && (submitted || touched.has(`${item.id}:${f}`))) fields[f] = "Add a date and a time.";
      return { message: s?.message ?? (submitted && v && !v.ok ? v.message : undefined), fields, attention: !!s || (submitted && (clientInvalid || Boolean(halfField(item.id)))) };
    },

    /** Before saving: if any block is invalid, reveal the problems and focus the first one. */
    revealProblems(): boolean {
      const bad = items.filter((i) => validations.get(i.id)?.ok === false);
      if (bad.length === 0) return false;
      setSubmitted(true);
      const v = validations.get(bad[0].id);
      openAt(bad[0], v && !v.ok ? Object.keys(v.fields)[0] : undefined);
      return true;
    },

    halfDates,
    isHalfDate,
    halfDate(id: string, field: string, on: boolean) {
      setHalfDates((current) => {
        const key = `${id}:${field}`;
        if (current.has(key) === on) return current;
        const next = new Set(current);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    /** Before saving or publishing: opens the first half-filled schedule date, if there is one. */
    revealHalfDates(): boolean {
      const item = items.find((i) => halfField(i.id));
      if (!item) return false;
      const field = halfField(item.id)!;
      setTouched((s) => new Set([...s, `${item.id}:${field}`]));
      openAt(item, field);
      return true;
    },

    /** Maps server block errors onto the items that were sent (by id, else by position). */
    applyServerErrors(errors: BlockListErrors, sent: readonly EditableItem[]) {
      const next = serverErrors(errors, sent);
      setServer(next);
      setSubmitted(true);
      const first = items.find((i) => next.byId[i.id]);
      if (first) openAt(first, Object.keys(next.byId[first.id].fields ?? {})[0]);
    },

    /** Opens a block's settings (the row's button, a menu, or the preview). */
    edit(id: string, at: Partial<OpenBlock> = {}) {
      const item = items.find((i) => i.id === id);
      if (!item) return;
      openAt(item);
      setOpen({ id, tab: "details", ...at });
    },
    /** Moves between the tabs and power-ups of the open block. Leaving a power-up puts focus on its row. */
    go(at: Partial<OpenBlock>) {
      setOpen((o) => o && { ...o, sub: undefined, ...at });
      if (open) focus(...(open.sub && !at.sub ? [blockFieldId(open.id, `powerup-${open.sub}`)] : []), ctrlId(open.id, "back"));
    },
    /** Switches between a link's tabs, leaving focus on the tab. */
    tab(tab: LinkTab) {
      setOpen((o) => o && { id: o.id, tab });
    },
    /** Switches between the pre-save details screen's tabs, leaving focus on the tab. */
    screen(screen: PreSaveTab) {
      setOpen((o) => o && { ...o, screen });
    },
    close() {
      if (open) focus(ctrlId(open.id, "toggle"), "archive-back", "add-block");
      setOpen(null);
    },

    /** Adds a block at the end, before another one, or at the end of a collection, and opens it. */
    add(type: EditableBlockType, { before, collection, values }: { before?: string; collection?: string; values?: FieldValues } = {}) {
      if (items.length >= MAX_BLOCKS) return;
      const item = createItem(type);
      item.values = { ...item.values, ...values, ...(collection ? { collection } : {}) };
      const at = before ? items.findIndex((i) => i.id === before) : -1;
      setItems(at < 0 ? [...items, item] : [...items.slice(0, at), item, ...items.slice(at)]);
      const name = BLOCK_DEFINITIONS[type].label.toLowerCase();
      say(`Added a ${type === "collection" ? name : `${name} block`}${at < 0 ? " at the end" : ""}${place(item)}.`);
      openAt(item, FIRST_FIELD[type]);
    },

    /** Makes the changes chosen under What to add next: one block moved to the top, and new ones to fill in. One Undo takes them all back. */
    applyNext(move: string | undefined, added: { top: readonly EditableItem[]; end: readonly EditableItem[] }) {
      const fresh = [...added.top, ...added.end];
      const from = items.findIndex((i) => i.id === move);
      const moved = items[from];
      if ((!moved && fresh.length === 0) || items.length + fresh.length > MAX_BLOCKS) return;
      const after = items[from + 1]?.id;
      const text = [moved && `Moved “${itemLabel(moved)}” to the top`, fresh.length && `${moved ? "added" : "Added"} ${fresh.length === 1 ? "a block" : `${fresh.length} blocks`}`].filter(Boolean).join(" and ");
      setItems((xs) => arrange(xs, { move, ...added }));
      setUndo({
        key: newBlockId(),
        text,
        restore: (xs) => {
          const rest = xs.filter((i) => !fresh.some((f) => f.id === i.id));
          const back = rest.find((i) => i.id === move);
          if (!back) return rest;
          const others = rest.filter((i) => i !== back);
          const at = others.findIndex((i) => i.id === after);
          return at < 0 ? [...others, back] : [...others.slice(0, at), back, ...others.slice(at)];
        },
      });
      say(`${text}.`);
      if (fresh[0]) openAt(fresh[0], FIRST_FIELD[fresh[0].type]);
      else {
        setOpen(null);
        setSelected(moved.id);
        focus(ctrlId(moved.id, "toggle"));
      }
    },

    /** Adds social icons above the other blocks, starting with one platform; the dialog that asked stays open. */
    addSocial(platform: string) {
      if (items.length >= MAX_BLOCKS) return;
      const item = createItem("social");
      item.rows = [{ ...newSocialRow(), platform }];
      setItems([item, ...items]);
      say("Added social icons at the top.");
      focus(blockFieldId(item.id, "items.0.url"));
    },

    update(id: string, field: string, value: string) {
      setItems((xs) => xs.map((i) => (i.id === id ? { ...i, values: { ...i.values, [field]: value } } : i)));
      clearServer(id);
    },
    /** Sets one option of a block, turning it off on every other block, archived ones too: only one can have it, also after a restore. */
    updateOnly(id: string, field: "animation" | "priority", value: string) {
      const others = items.filter((i) => i.id !== id && (i.values[field] || "none") !== "none");
      setItems((xs) =>
        xs.map((i) => (i.id === id ? { ...i, values: { ...i.values, [field]: value } } : value !== "none" && others.some((o) => o.id === i.id) ? { ...i, values: { ...i.values, [field]: "none" } } : i)),
      );
      clearServer(id);
      if (value !== "none" && others.length) say(`Turned off for ${named(others)}.`);
    },
    /** `focusId`: where focus goes when the control used is gone afterwards. */
    setRules(id: string, rules: RuleInput[], message: string, focusId?: string) {
      change([id], (i) => ({ ...i, rules }));
      clearServer(id);
      say(message);
      if (focusId) focus(focusId);
    },

    /** Social rows: Move up / Move down keep focus on the control used and announce the move, like blocks. */
    rows(id: string) {
      const item = items.find((i) => i.id === id);
      const rows = item?.rows ?? [];
      const updateRows = (fn: (current: SocialRow[]) => SocialRow[]) => {
        setItems((xs) => xs.map((i) => (i.id === id ? { ...i, rows: fn(i.rows ?? []) } : i)));
        clearServer(id);
      };
      return {
        add(platform?: string) {
          if (rows.length >= MAX_SOCIAL_ITEMS) return;
          updateRows((current) => [...current, { ...newSocialRow(), ...(platform ? { platform } : {}) }]);
          say(`Added social link ${rows.length + 1} of ${rows.length + 1}.`);
          focus(blockFieldId(id, `items.${rows.length}.${platform ? "url" : "platform"}`));
        },
        remove(index: number) {
          const row = rows[index];
          if (!row) return;
          updateRows((current) => current.filter((r) => r.key !== row.key));
          say(`Removed social link ${index + 1} (${rowLabel(row)}). Save to keep this change.`);
          const target = index < rows.length - 1 ? index : index - 1;
          focus(...(target >= 0 ? [rowControlId(id, target, "remove")] : []), blockFieldId(id, "items"));
        },
        move(from: number, to: number, via: "up" | "down" | "drag") {
          if (to < 0 || to >= rows.length || from === to) return;
          updateRows((current) => moveItem(current, from, to));
          say(`Moved social link ${rowLabel(rows[from])} to position ${to + 1} of ${rows.length}.`);
          if (via !== "drag") focus(rowControlId(id, to, via), rowControlId(id, to, via === "up" ? "down" : "up"));
        },
        change(index: number, field: "platform" | "url" | "color", value: string) {
          updateRows((current) => current.map((r, i) => (i === index ? { ...r, [field]: field === "color" ? value || undefined : value } : r)));
        },
        show(index: number, on: boolean) {
          updateRows((current) => current.map((r, i) => (i === index ? { ...r, hidden: on ? undefined : true } : r)));
        },
      };
    },

    /** A pre-save's service rows, found by their click target. */
    services(id: string) {
      const rows = items.find((i) => i.id === id)?.services ?? [];
      const updateRows = (fn: (current: ServiceRow[]) => ServiceRow[]) => {
        setItems((xs) => xs.map((i) => (i.id === id ? { ...i, services: fn(i.services ?? []) } : i)));
        clearServer(id);
      };
      return {
        rows,
        /** The new row's target, or null when there is no room. */
        add(service: string): string | null {
          if (rows.length >= MAX_PRESAVE_SERVICES) return null;
          const row = newServiceRow(service);
          updateRows((current) => [...current, row]);
          say(`Added ${serviceName(row)}. Add its address to show it.`);
          return serviceKey(row);
        },
        remove(key: string) {
          const row = rows.find((r) => serviceKey(r) === key);
          if (!row) return;
          updateRows((current) => current.filter((r) => serviceKey(r) !== key));
          say(`Removed ${serviceName(row)}. Save to keep this change.`);
          focus(blockFieldId(id, "add-service"));
        },
        move(from: number, to: number) {
          if (to < 0 || to >= rows.length || from === to) return;
          updateRows((current) => moveItem(current, from, to));
        },
        /** A first address shows the row, and clearing the address hides it: a row without one can't be shown. */
        change(key: string, patch: Partial<ServiceRow>) {
          updateRows((current) =>
            current.map((row) => {
              if (serviceKey(row) !== key) return row;
              const next = { ...row, ...patch };
              if (patch.url !== undefined && !patch.url.trim()) next.hidden = true;
              else if (patch.url !== undefined && !row.url.trim()) next.hidden = undefined;
              if (!next.hidden) delete next.hidden;
              return next;
            }),
          );
        },
      };
    },

    /** A product's photos: like the social rows, each move keeps focus on the control used and is announced. */
    photos(id: string) {
      const photos = items.find((i) => i.id === id)?.photos ?? [];
      const updatePhotos = (fn: (current: ProductPhotoInput[]) => ProductPhotoInput[]) => {
        setItems((xs) => xs.map((i) => (i.id === id ? { ...i, photos: fn(i.photos ?? []) } : i)));
        clearServer(id);
      };
      return {
        add(src: string) {
          if (photos.length >= MAX_PRODUCT_PHOTOS) return;
          updatePhotos((current) => [...current, { src, alt: "" }]);
          say(`Added photo ${photos.length + 1} of ${photos.length + 1}. Describe it.`);
          focus(blockFieldId(id, `photos.${photos.length}.alt`));
        },
        remove(index: number) {
          if (!photos[index]) return;
          updatePhotos((current) => current.filter((_, i) => i !== index));
          say(`Removed photo ${index + 1}. Save to keep this change.`);
          const target = index < photos.length - 1 ? index : index - 1;
          focus(...(target >= 0 ? [photoControlId(id, target, "remove")] : []), blockFieldId(id, "photos"));
        },
        move(from: number, to: number, via: "up" | "down" | "drag") {
          if (to < 0 || to >= photos.length || from === to) return;
          updatePhotos((current) => moveItem(current, from, to));
          say(`Moved photo ${from + 1} to position ${to + 1} of ${photos.length}.`);
          if (via !== "drag") focus(photoControlId(id, to, via), photoControlId(id, to, via === "up" ? "down" : "up"));
        },
        alt(index: number, value: string) {
          updatePhotos((current) => current.map((p, i) => (i === index ? { ...p, alt: value } : p)));
        },
      };
    },

    touch(id: string, field: string) {
      setTouched((s) => (s.has(`${id}:${field}`) ? s : new Set([...s, `${id}:${field}`])));
    },

    setVisible(ids: readonly string[], visible: boolean) {
      const group = items.filter((i) => ids.includes(i.id));
      change(ids, (i) => ({ ...i, visible }));
      ids.forEach(clearServer);
      say(`${visible ? "Shown" : "Hidden"}: ${named(group)}.`);
    },

    select: (id: string) => setSelected(id),
    /** Moves focus once the next render is done. */
    focus,
    /** Finishes a move of focus that something else, like a closing menu, held up. */
    settleFocus,

    /**
     * Moves a block among the blocks it is listed with and announces it. Focus stays on the control
     * used ("menu": the row's menu button, which moves with the block).
     */
    move(id: string, to: number, via: "drag" | "menu", container?: string) {
      const item = items.find((i) => i.id === id);
      if (!item) return;
      const around = inContainer(container ?? collectionOf(item, items));
      const from = around.indexOf(item);
      if (to < 0 || to >= around.length || from === to) return;
      setItems(moveItem(items, items.indexOf(item), items.indexOf(around[to])));
      say(`Moved “${itemLabel(item)}” to position ${to + 1} of ${around.length}${container ? "" : place(item)}.`);
      if (via === "menu") focus(ctrlId(id, "menu"));
    },

    /** Puts links, songs, and products shown on Home, at the end of a collection ("" takes them out), or before one of its blocks. */
    moveTo(ids: readonly string[], collection: string, before?: string) {
      const group = items.filter((i) => ids.includes(i.id) && isCollectable(i.type) && inLinks(i)).map((i) => ({ ...i, values: { ...i.values, collection } }));
      if (group.length === 0) return;
      const rest = items.filter((i) => !group.some((g) => g.id === i.id));
      const at = before ? rest.findIndex((i) => i.id === before) : -1;
      setItems(at < 0 ? [...rest, ...group] : [...rest.slice(0, at), ...group, ...rest.slice(at)]);
      const target = items.find((i) => i.id === collection);
      say(`Moved ${named(group)} ${target ? `to “${itemLabel(target)}”` : "out of the collection"}.`);
      // The row is drawn again in its new place, so its button is a new one.
      if (group.length === 1) focus(ctrlId(group[0].id, "menu"));
    },

    /**
     * Puts a player where a link is, with its address, title and thumbnail (as the cover). The link itself goes
     * to the archive, so its settings and click counts aren't lost, and Undo takes the whole change back.
     * A video can't be in a collection, so it goes right after the one its link was in.
     */
    toPlayer(id: string, type: "video" | "music", url: string) {
      const link = items.find((i) => i.id === id);
      if (link?.type !== "link" || link.archived || items.length >= MAX_BLOCKS) return;
      const collection = collectionOf(link, items);
      const player = createItem(type);
      const carried = playerOptions(link, type === "video" ? items.find((i) => i.id === collection) : undefined);
      player.visible = carried.visible;
      if (carried.rules) player.rules = carried.rules;
      player.values = {
        ...player.values,
        url,
        title: link.values.title,
        cover: link.values.thumbnail,
        ...carried.values,
        ...(type === "music" ? { collection, layout: link.values.layout === "featured" ? "expanded" : "compact" } : {}),
      };
      // Only one block is animated, so the archived link gives its animation up.
      const next = items.map((i) => (i.id === id ? setAside({ ...i, values: { ...i.values, animation: "none" } }) : i));
      const at = type === "video" && collection ? next.findIndex((i) => i.id === collection) + 1 : next.findIndex((i) => i.id === id);
      next.splice(at, 0, player);
      const text = `“${itemLabel(link)}” is now a ${type} block`;
      setItems(next);
      setUndo({ key: newBlockId(), text, restore: (xs) => xs.filter((i) => i.id !== player.id).map((i) => (i.id === id ? putBack({ ...i, values: { ...i.values, animation: link.values.animation ?? "" } }) : i)) });
      say(`${text}. The link is in the archive.`);
      openAt(player, "url");
    },

    duplicate(id: string) {
      const index = items.findIndex((i) => i.id === id);
      if (index < 0 || items.length >= MAX_BLOCKS) return;
      const copy = duplicateItem(items[index]);
      setItems([...items.slice(0, index + 1), copy, ...items.slice(index + 1)]);
      setOpen(null);
      say(`Duplicated “${itemLabel(copy)}”. The copy is right after it.`);
      focus(ctrlId(copy.id, "toggle"));
    },

    /** Sets blocks aside. Restoring puts each back where it was. */
    archive(ids: readonly string[]) {
      const group = items.filter((i) => ids.includes(i.id) && i.type !== "collection");
      if (group.length === 0) return;
      const gone = group.map((i) => i.id);
      const text = `Archived ${named(group)}`;
      change(gone, setAside);
      setUndo({ key: newBlockId(), text, restore: (xs) => xs.map((i) => (gone.includes(i.id) ? putBack(i) : i)) });
      say(`${text}. Find it in the archive.`);
      setOpen(null);
      const around = inContainer(collectionOf(group[0], items));
      const after = around.slice(around.indexOf(group[0])).find((i) => !gone.includes(i.id));
      focus(...(after ? [ctrlId(after.id, "toggle")] : []), "add-block");
    },
    restore(ids: readonly string[]) {
      change(ids, putBack);
      say(`Restored ${named(items.filter((i) => ids.includes(i.id)))}.`);
      focus("archive-back", ...ids.map((id) => ctrlId(id, "back")));
    },

    /** Deletes a collection; its links are archived. */
    removeCollection(id: string) {
      const index = items.findIndex((i) => i.id === id);
      const item = items[index];
      if (!item) return;
      const links = inContainer(id).map((i) => i.id);
      setItems(items.filter((i) => i.id !== id).map((i) => (links.includes(i.id) ? setAside(i) : i)));
      const text = `Deleted “${itemLabel(item)}”`;
      // Back before the block that followed it, wherever that is by then; at the end once it's gone.
      const next = items[index + 1]?.id;
      setUndo({
        key: newBlockId(),
        text,
        restore: (xs) => {
          const back = xs.map((i) => (links.includes(i.id) ? putBack(i) : i));
          const at = back.findIndex((i) => i.id === next);
          return at < 0 ? [...back, item] : [...back.slice(0, at), item, ...back.slice(at)];
        },
      });
      say(`${text}. ${links.length ? `Its ${links.length === 1 ? "item is" : `${links.length} items are`} in the archive.` : ""}`);
      focus("undo", "add-block");
    },
    /** Deletes an archived block for good. */
    remove(id: string) {
      const item = items.find((i) => i.id === id);
      if (!item) return;
      setItems(items.filter((i) => i.id !== id));
      clearServer(id);
      setUndo(null);
      say(`Deleted “${itemLabel(item)}”. Save to keep this change.`);
      focus("archive-back");
    },

    takeBack() {
      if (!undo) return;
      const back = undo.restore(items);
      if (back.length > MAX_BLOCKS) return say(`There's no room to undo this: a profile can have ${MAX_BLOCKS} blocks.`);
      setItems(back);
      setUndo(null);
      say("Undone.");
      focus("add-block");
    },
    /** Closes the offer to undo; `button` when the visitor closed it themselves. */
    dismissUndo(button = false) {
      setUndo(null);
      if (button) focus("add-block", "select-blocks");
    },
  };
}

export type BlockListState = ReturnType<typeof useBlockList>;
