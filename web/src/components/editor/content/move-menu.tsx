"use client";

import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, FolderInput, FolderOutput, Move } from "lucide-react";
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { collectionOf, hasPowerUps, itemLabel, SHOP_CONTAINER, type EditableItem } from "../block-items";
import type { BlockListState } from "../use-block-list";

const row = "min-h-11 ed-lg:min-h-9";

/** "Move": every way to reorder a block without dragging, and the collections a link can go into. */
export function MoveMenu({ item, list, shop = false }: { item: EditableItem; list: BlockListState; shop?: boolean }) {
  // The Shop tab lists products together; that isn't a collection.
  const container = shop ? "" : collectionOf(item, list.items);
  const around = list.inContainer(shop ? SHOP_CONTAINER : container);
  const index = around.indexOf(item);
  const last = around.length - 1;
  const collections = !shop && (hasPowerUps(item.type) || item.type === "product") ? list.inContainer("").filter((i) => i.type === "collection" && i.id !== container) : [];
  if (last === 0 && !container && collections.length === 0) return null;
  const steps = [
    { label: "Move up", Icon: ArrowUp, to: index - 1, off: index === 0 },
    { label: "Move down", Icon: ArrowDown, to: index + 1, off: index === last },
    { label: "Move to top", Icon: ArrowUpToLine, to: 0, off: index === 0 },
    { label: "Move to bottom", Icon: ArrowDownToLine, to: last, off: index === last },
  ];
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className={row}>
        <Move aria-hidden="true" />
        Move
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-w-64 min-w-48">
        {steps.map(({ label, Icon, to, off }) => (
          <DropdownMenuItem key={label} className={row} disabled={off} onSelect={() => list.move(item.id, to, "menu", shop ? SHOP_CONTAINER : undefined)}>
            <Icon aria-hidden="true" />
            {label}
          </DropdownMenuItem>
        ))}
        {(container || collections.length > 0) && <DropdownMenuSeparator />}
        {container && (
          <DropdownMenuItem className={row} onSelect={() => list.moveTo([item.id], "")}>
            <FolderOutput aria-hidden="true" />
            Out of the collection
          </DropdownMenuItem>
        )}
        {collections.map((c) => (
          <DropdownMenuItem key={c.id} className={row} onSelect={() => list.moveTo([item.id], c.id)}>
            <FolderInput aria-hidden="true" />
            <span className="truncate">To “{itemLabel(c)}”</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
