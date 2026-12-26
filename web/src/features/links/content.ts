import type { Block } from "@/features/blocks/block";
import { clickPath } from "@/features/analytics/paths";
import { parseEmbed } from "@/features/blocks/embeds";
import type { LockedKind } from "@/features/blocks/title";
import { vcardFileNames, vcardPath } from "@/features/blocks/vcard";
import { shownCover } from "@/features/media/cover-fields";

/**
 * What a visitor gets after unlocking a video, song, picture, text card or contact card: an allowlist per type, the
 * only way a locked block's content leaves the server. The config is never spread, so a secret, a rule, a schedule
 * or a server-only field can't travel with it.
 */

export type UnlockedPlayer = { url: string; playerId?: string; title?: string; showTitle?: boolean; cover?: string; line?: string; size?: "compact" | "expanded"; isNew?: boolean };
export type UnlockedImage = { src: string; alt: string; width: number; height: number; caption?: string; aspect: string; href?: string };
export type UnlockedText = { title?: string; markdown: string; align: "inherit" | "left" | "center" };
export type UnlockedContact = {
  label: string;
  firstName?: string;
  lastName?: string;
  organization?: string;
  jobTitle?: string;
  email?: string;
  phone?: string;
  website?: string;
  note?: string;
  href: string;
  fileName: string;
};

export function unlockedContent(block: Extract<Block, { type: LockedKind }>, profileId: string, pass: string): UnlockedPlayer | UnlockedImage | UnlockedText | UnlockedContact | null {
  switch (block.type) {
    case "video":
    case "music": {
      const embed = parseEmbed(block.config.url, block.type);
      if (!embed) return null;
      const { playerId, title, showTitle } = block.config;
      const player = { url: embed.canonicalUrl, playerId, title, showTitle, cover: shownCover(block.config) };
      if (block.type === "video") return player;
      return { ...player, line: block.config.line, size: block.config.layout, isNew: block.config.isNew };
    }
    case "image": {
      const { src, alt, width, height, caption, aspect, href, decorative } = block.config;
      // Never the outside address: the link goes through `/go`, which asks for the pass.
      return { src, alt, width, height, caption, aspect, href: href && !decorative ? `${clickPath(profileId, block.id)}?k=${pass}` : undefined };
    }
    case "text": {
      const { title, markdown, align } = block.config;
      return { title, markdown, align };
    }
    case "contact": {
      const { label, firstName, lastName, organization, jobTitle, email, phone, website, note } = block.config;
      return { label, firstName, lastName, organization, jobTitle, email, phone, website, note, href: `${vcardPath(profileId, block.id)}?k=${pass}`, fileName: vcardFileNames(block.config).ascii };
    }
  }
}
