import type { Block } from "./block";
import { contactDisplayName } from "./vcard";
import { parseEmbed } from "./embeds";
import { isReleased } from "./presave";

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
