"use client";

import { Ban, Image as ImageIcon, Pencil, Plus, Smile, X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useRef, useState } from "react";
import { LINK_ICON_COMPONENTS } from "@/components/profile/link-icons";
import { LINK_ICONS, type LinkIcon } from "@/features/blocks/link-options";
import { stillUrl } from "@/features/media/layout.mjs";
import { isMediaUrl } from "@/lib/validation/media";
import { blockFieldId, type BlockEditorProps } from "../block-editors";
import { itemLabel, type EditableItem } from "../block-items";
import { MediaPicker } from "../media-picker";
import type { BlockListState } from "../use-block-list";
import { TYPE_ICONS } from "./types";
import { EditorDialog, IconCircle, PILL_INK } from "./ui";

/** What stands for a block in the list: a link's thumbnail or icon, else its type's icon. */
export function BlockTile({ item, className = "size-9.5 rounded-xl" }: { item: EditableItem; className?: string }) {
  const { icon } = item.values;
  // A link's thumbnail, or a product's cover photo.
  const thumbnail = item.type === "product" ? item.photos?.[0]?.src : item.values.thumbnail;
  const linkLike = item.type === "link" || item.type === "presave";
  const Icon = (linkLike && LINK_ICON_COMPONENTS[icon as LinkIcon]) || TYPE_ICONS[item.type];
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden bg-cl-inset text-cl-ink ${className}`} aria-hidden="true">
      {(linkLike || item.type === "product") && isMediaUrl(thumbnail) ? (
        // eslint-disable-next-line @next/next/no-img-element -- same-origin uploaded media, already resized
        <img src={stillUrl(thumbnail)} alt="" loading="lazy" decoding="async" className={`size-full ${item.type === "presave" ? "object-contain" : "object-cover"}`} />
      ) : (
        <Icon className="size-4.5" />
      )}
    </span>
  );
}

const CHOICES = [
  { id: "image", label: "Image", Icon: ImageIcon },
  { id: "icon", label: "Icon", Icon: Smile },
  { id: "none", label: "None", Icon: Ban },
] as const;

/** A link's or pre-save's tile as a button: choose an uploaded image, an icon, or neither. */
export function ThumbnailButton({ item, list, media, disabled, large = false }: { item: EditableItem; list: BlockListState; media: BlockEditorProps["media"]; disabled: boolean; large?: boolean }) {
  const [open, setOpen] = useState(false);
  const [icons, setIcons] = useState(false);
  const [picking, setPicking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { thumbnail, icon } = item.values;
  const current = thumbnail ? "image" : icon ? "icon" : "none";
  const set = (next: { thumbnail?: string; icon?: string }) => {
    list.update(item.id, "thumbnail", next.thumbnail ?? "");
    list.update(item.id, "icon", next.icon ?? "");
  };
  const name = itemLabel(item);
  return (
    <>
      <PopoverPrimitive.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setIcons(current === "icon");
        }}
      >
        <PopoverPrimitive.Trigger asChild>
          <button
            ref={trigger}
            id={large ? blockFieldId(item.id, "thumbnail") : undefined}
            type="button"
            disabled={disabled}
            aria-label={`Thumbnail of “${name}”`}
            className={`relative shrink-0 outline-none after:absolute after:-inset-0.75 focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2 focus-visible:ring-offset-cl-surface disabled:cursor-not-allowed rounded-xl ${large ? "" : "hover:opacity-80"}`}
          >
            <BlockTile item={item} className={large ? "size-10.75 rounded-xl" : undefined} />
            {large && (
              <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border border-cl-line bg-cl-surface" aria-hidden="true">
                {current === "none" ? <Plus className="size-3" /> : <Pencil className="size-2.5" />}
              </span>
            )}
          </button>
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align={large ? "end" : "start"}
            sideOffset={8}
            collisionPadding={12}
            aria-label={`Thumbnail of “${name}”`}
            className="editor-scope z-50 grid w-76.5 max-w-[calc(100vw-1.5rem)] gap-4 rounded-3xl border border-cl-line bg-cl-surface p-4 text-sm text-cl-ink shadow-[0_8px_40px_rgb(0_0_0/0.14)] outline-none motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0"
          >
            <div className="relative flex min-h-8 items-center justify-center max-ed-lg:min-h-11">
              <h3 className="text-base font-semibold">Thumbnail</h3>
              <PopoverPrimitive.Close asChild>
                <IconCircle Icon={X} label="Close" className="absolute! right-0" />
              </PopoverPrimitive.Close>
            </div>
            <div role="group" aria-label="Kind of thumbnail" className="grid grid-cols-3 gap-0.5 rounded-full bg-cl-inset p-0.5">
              {CHOICES.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={id === "icon" ? icons : !icons && current === id}
                  onClick={() => {
                    setIcons(id === "icon");
                    if (id === "none") set({});
                    if (id === "image") {
                      setOpen(false);
                      setPicking(true);
                    }
                  }}
                  className="flex min-h-11 items-center ed-lg:min-h-8 justify-center gap-1.5 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-cl-accent aria-pressed:bg-cl-surface aria-pressed:font-medium aria-pressed:shadow-[0_0_0_1px_var(--cl-line-strong)]"
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
            {icons ? (
              <div role="group" aria-label="Icons" className="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto p-0.5">
                {LINK_ICONS.map((id) => {
                  const Icon = LINK_ICON_COMPONENTS[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={id.replace(/-/g, " ")}
                      title={id.replace(/-/g, " ")}
                      aria-pressed={icon === id}
                      onClick={() => set({ icon: id })}
                      className="grid h-10.5 place-items-center rounded-xl outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent aria-pressed:bg-cl-ink aria-pressed:text-cl-surface"
                    >
                      <Icon className="size-4.5" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-cl-ink-2">{current === "image" ? "Square images work best. Choose Image to replace it." : `Add an image or an icon to make the ${item.type === "presave" ? "pre-save" : "link"} stand out.`}</p>
            )}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      <EditorDialog
        open={picking}
        onClose={() => setPicking(false)}
        title="Thumbnail image"
        width="max-w-120"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          trigger.current?.focus();
        }}
      >
        <div className="grid gap-4 overflow-y-auto px-5 pb-5">
          {media ? (
            <MediaPicker
              kind="background"
              testId="thumbnail"
              nouns={{ noun: "image", plural: "images" }}
              id={`${blockFieldId(item.id, "thumbnail")}-upload`}
              label="Your images"
              value={isMediaUrl(thumbnail) ? thumbnail : undefined}
              onSelect={(url) => set({ thumbnail: url })}
              onClear={() => set({})}
              library={media.library}
              selectedInEditor={media.selectedInEditor}
              disabled={disabled}
            />
          ) : (
            <p className="text-cl-ink-2">Your uploaded images aren&apos;t available here. Reload the page to try again.</p>
          )}
          <button type="button" className={PILL_INK} onClick={() => setPicking(false)}>
            Done
          </button>
        </div>
      </EditorDialog>
    </>
  );
}
