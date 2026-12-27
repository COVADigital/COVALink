import type { Block } from "./block";
import { contactDisplayName } from "./vcard";
import { parseEmbed } from "./embeds";
import { isReleased } from "./presave";

/** Types whose content is absent from the public page while locked (a link and a pre-save keep their own face). */
export type LockedKind = "video" | "music" | "image" | "text" | "contact";
export const isLockedKind = (type: Block["type"]): type is LockedKind => ["video", "music", "image", "text", "contact"].includes(type);

/** What a locked block's dialog and emails call it. */
export const LOCKED_NOUNS: Record<LockedKind | "link" | "presave", string> = { link: "link", presave: "pre-save", video: "video", music: "song", image: "picture", text: "text", contact: "contact card" };

/** What a locked block without a title of its own is called. Never taken from its content. */
export const LOCKED_NAMES: Record<LockedKind, string> = { video: "Locked video", music: "Locked song", image: "Locked picture", text: "Locked text", contact: "Contact card" };

/** The owner's title for a locked block, if it has one. A picture has none: its description and caption are content. */
export const lockedTitle = (block: Extract<Block, { type: LockedKind }>) =>
  block.type === "image" ? undefined : block.type === "contact" ? block.config.label : block.config.title;

/** What a locked block is called wherever the public can see it. */
export const faceName = (block: Extract<Block, { type: LockedKind }>) => lockedTitle(block) ?? LOCKED_NAMES[block.type];

/** What the owner's numbers call a block: its own title or button label, else its kind. */
export function blockTitle(block: Block, now: number): string {
  switch (block.type) {
    case "link":
    case "product":
    case "subscribe":
    case "message":
      return block.config.title;
    case "presave":
      return (isReleased(block.config, now) && block.config.releasedTitle) || block.config.title;
    case "video":
    case "music":
      return block.config.title ?? parseEmbed(block.config.url, block.type)?.defaultTitle ?? (block.type === "video" ? "Video" : "Song");
    case "email":
    case "phone":
      return block.config.label;
    case "contact":
      return block.config.label || contactDisplayName(block.config);
    case "social":
      return "Social links";
    case "image":
      return block.config.alt ? `Image: ${block.config.alt}` : "Image";
    case "text":
      return block.config.title ?? "Text";
    case "heading":
      return block.config.text;
    case "collection":
      return block.config.title ?? "Collection";
    case "divider":
      return "Divider";
    case "spacer":
      return "Spacer";
  }
}
