"use client";

import { ChevronRight, Contact, LayoutGrid, Lightbulb, Link2, Play, Search, ShoppingBag, Text, type LucideIcon } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { BLOCK_DEFINITIONS, EDITABLE_BLOCK_TYPES, type EditableBlockType } from "@/features/blocks/definitions";
import { parseEmbed } from "@/features/blocks/embeds";
import { parseLinkUrl } from "@/lib/validation/url";
import { AudienceContext, type BlockEditorProps } from "../block-editors";
import type { FieldValues } from "../block-items";
import { AddPreSaveStep } from "./presave";
import { TYPE_ICONS } from "./types";
import { EditorDialog, ROW } from "./ui";

const GROUPS: { id: string; label: string; Icon: LucideIcon; types: readonly EditableBlockType[] }[] = [
  // Filled in from what the page is for.
  { id: "suggested", label: "Suggested", Icon: Lightbulb, types: [] },
  { id: "links", label: "Links", Icon: Link2, types: ["link", "collection", "social"] },
  { id: "commerce", label: "Commerce", Icon: ShoppingBag, types: ["product"] },
  { id: "media", label: "Media", Icon: Play, types: ["image", "video", "music", "presave"] },
  { id: "contact", label: "Contact", Icon: Contact, types: ["message", "contact", "email", "phone", "subscribe"] },
  { id: "text", label: "Text and layout", Icon: Text, types: ["heading", "text", "divider", "spacer"] },
  { id: "all", label: "View all", Icon: LayoutGrid, types: EDITABLE_BLOCK_TYPES },
];
const TILES: EditableBlockType[] = ["collection", "link", "product", "contact"];

export type AddChoice = { type: EditableBlockType; values?: FieldValues };

/** A pasted address, as what it can be added as: a player when the site has one, and always a link. */
function pasted(text: string): (AddChoice & { label: string })[] {
  if (!/^https?:\/\/|^[^\s.]+(\.[^\s.]+)+([/?#]\S*)?$/i.test(text)) return [];
  const url = parseLinkUrl(text);
  if (!url) return [];
  const host = url.hostname.replace(/^www\./, "");
  const players = (["video", "music"] as const).flatMap((type) => {
    const embed = parseEmbed(text, type);
    return embed ? [{ type, values: { url: text }, label: `Add a ${embed.label} player` }] : [];
  });
  return [...players, { type: "link", values: { url: url.toString(), title: host.slice(0, 100) }, label: `Add a link to ${host}` }];
}

/** Everything that can be added. The search box also takes an address, which becomes a link in one step. */
export function AddDialog({ media, suggested, only, onClose, onAdd }: { media: BlockEditorProps["media"]; suggested: readonly EditableBlockType[]; only?: readonly EditableBlockType[]; onClose: () => void; onAdd: (choice: AddChoice) => void }) {
  /** With `only` (a collection's +) there are no groups: just those kinds, and the address box. */
  // Choosing Music Pre-save opens its own step first.
  const [presave, setPresave] = useState(false);
  const added = useRef(false);
  const [text, setText] = useState("");
  const [group, setGroup] = useState("suggested");
  const { subscribeEnabled, messagesAllowed } = useContext(AudienceContext);
  const query = text.trim().toLowerCase();
  const found = pasted(text.trim()).filter((f) => !only || only.includes(f.type));
  const types = (
    query
      ? EDITABLE_BLOCK_TYPES.filter((t) => `${BLOCK_DEFINITIONS[t].label} ${BLOCK_DEFINITIONS[t].description}`.toLowerCase().includes(query))
      : (only ?? (group === "suggested" ? suggested : GROUPS.find((g) => g.id === group)?.types) ?? [])
  ).filter((t) => (!only || only.includes(t)) && (t !== "subscribe" || subscribeEnabled) && (t !== "message" || messagesAllowed));
  const choose = ({ type, values }: AddChoice) => {
    if (type === "presave" && !values) return setPresave(true);
    added.current = true;
    onClose();
    // A product added here is on the page; one added on the Shop tab starts on the Shop page only.
    onAdd({ type, values: type === "product" ? { ...values, onPage: "true" } : values });
  };
  if (presave) {
    return (
      <EditorDialog open onClose={onClose} title={BLOCK_DEFINITIONS.presave.label} back={() => setPresave(false)} divider onCloseAutoFocus={(e) => added.current && e.preventDefault()}>
        <AddPreSaveStep media={media} onContinue={(values) => choose({ type: "presave", values })} />
      </EditorDialog>
    );
  }
  return (
    // The new block's first field takes the focus, not the button that opened this.
    <EditorDialog open onClose={onClose} title="Add" width="max-w-245" divider onCloseAutoFocus={(e) => added.current && e.preventDefault()}>
      <form
        className="flex min-h-0 flex-col px-4 pt-3.75 ed-md:px-11"
        onSubmit={(e) => {
          e.preventDefault();
          // The portal is inside the page's React tree: this form must not submit another one.
          e.stopPropagation();
          if (found[0]) choose(found[0]);
        }}
      >
        <div className="relative">
          <Search className="absolute top-1/2 left-4.5 size-4.5 -translate-y-1/2 text-cl-ink-2" aria-hidden="true" />
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste a link or search…"
            aria-label="Paste a link or search"
            maxLength={2048}
            autoComplete="off"
            autoFocus
            className="h-12 w-full rounded-full bg-cl-inset pr-4 pl-12 text-base outline-none placeholder:text-cl-ink-2 focus-visible:ring-2 focus-visible:ring-cl-accent"
          />
        </div>
        <div className={`mt-4 grid min-h-0 gap-4 ed-md:mt-9 ed-md:h-115 ed-md:gap-5 ${only ? "grid-rows-[minmax(0,1fr)]" : "grid-rows-[auto_minmax(0,1fr)] ed-md:grid-cols-[13.8rem_minmax(0,1fr)] ed-md:grid-rows-1"}`}>
          <div hidden={Boolean(only)} role="group" aria-label="Kinds of block" className={only ? "hidden" : "flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none] ed-md:flex-col ed-md:gap-0.5 ed-md:overflow-visible"}>
            {GROUPS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={!query && group === id}
                onClick={() => {
                  setText("");
                  setGroup(id);
                }}
                className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-full px-3.5 text-sm whitespace-nowrap outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset aria-pressed:bg-cl-inset aria-pressed:font-medium ed-lg:min-h-9.5 ed-lg:text-base"
              >
                <Icon className="size-4.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 overflow-y-auto pb-6 [scrollbar-width:thin]" data-testid="add-results">
            {found.length > 0 && (
              <ul className="mb-2 grid">
                {found.map((f) => (
                  <li key={f.type}>
                    <AddRow type={f.type} label={f.label} note={text.trim()} onClick={() => choose(f)} />
                  </li>
                ))}
              </ul>
            )}
            {!query && !only && group === "suggested" && (
              <div className="mb-4 grid grid-cols-2 gap-2 ed-md:grid-cols-4">
                {TILES.map((t) => {
                  const Icon = TYPE_ICONS[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => choose({ type: t })}
                      className="flex h-21 flex-col items-start justify-between rounded-2xl bg-cl-inset p-3.5 text-base outline-none hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset"
                    >
                      {BLOCK_DEFINITIONS[t].label}
                      <Icon className="size-5" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}
            {!query && !only && <h3 className="px-3.5 pb-1 text-sm text-cl-ink-2">{GROUPS.find((g) => g.id === group)?.label}</h3>}
            <ul className="grid">
              {types.map((t) => (
                <li key={t}>
                  <AddRow type={t} label={BLOCK_DEFINITIONS[t].label} note={BLOCK_DEFINITIONS[t].description} onClick={() => choose({ type: t })} />
                </li>
              ))}
            </ul>
            {query && types.length + found.length === 0 && (
              <p role="status" className="px-3.5 py-6 text-cl-ink-2">
                Nothing matches “{text.trim()}”. Paste a full address to add it as a link.
              </p>
            )}
          </div>
        </div>
      </form>
    </EditorDialog>
  );
}

function AddRow({ type, label, note, onClick }: { type: EditableBlockType; label: string; note: string; onClick: () => void }) {
  const Icon = TYPE_ICONS[type];
  return (
    <button type="button" onClick={onClick} className={`${ROW} min-h-15.75 px-3.5 focus-visible:ring-inset`} data-add={type}>
      <span className="grid size-11.5 shrink-0 place-items-center rounded-full bg-cl-ink text-cl-surface">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-base font-medium">{label}</span>
        <span className="truncate text-xs text-cl-ink-2">{note}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
    </button>
  );
}
