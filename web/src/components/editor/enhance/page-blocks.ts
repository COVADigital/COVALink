import type { PageBlock, Suggestion } from "@/features/profiles/page-types";
import { collectionOf, createItem, inLinks, type EditableItem } from "../block-items";

/** What the suggestions read of the page: the blocks visitors see, and the platforms among the social icons. */
export function readPage(items: readonly EditableItem[]): { blocks: PageBlock[]; socials: string[] } {
  const on = (i: EditableItem) => i.visible && !i.archived;
  const shown = items.filter((i) => on(i) && items.every((c) => c.id !== collectionOf(i, items) || on(c)));
  return {
    blocks: shown.map((i) => ({
      id: i.id,
      type: i.type,
      title: i.values.title || i.values.label || i.values.text || (i.values.markdown ?? "").split("\n")[0],
      url: i.values.url ?? "",
      top: inLinks(i) && !collectionOf(i, items),
    })),
    socials: shown.flatMap((i) => (i.type === "social" ? (i.rows ?? []).filter((r) => !r.hidden).map((r) => r.platform) : [])),
  };
}

/** The empty blocks the chosen suggestions add, split by where they go. */
export function newItems(add: readonly NonNullable<Suggestion["add"]>[]): { top: EditableItem[]; end: EditableItem[] } {
  const made = add.map(({ type, values, top }) => {
    const item = createItem(type);
    return { top, item: { ...item, values: { ...item.values, ...values } } };
  });
  return { top: made.filter((m) => m.top).map((m) => m.item), end: made.filter((m) => !m.top).map((m) => m.item) };
}
