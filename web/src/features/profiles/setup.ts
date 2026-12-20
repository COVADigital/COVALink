import { isDeepStrictEqual } from "node:util";
import { DEFAULT_THEME } from "@/features/themes/theme";
import type { ProfileDocument } from "./document";

export interface SetupStep {
  id: string;
  title: string;
  text: string;
  action: string;
  /** Where in the editor it is done. */
  open: "header" | "add" | "design" | "content";
  done: boolean;
}

/** What a new page still needs, read from its draft. */
export function setupSteps(draft: ProfileDocument, isPublished: boolean): SetupStep[] {
  const { header, blocks, theme } = draft;
  // A block that is archived or switched off isn't on the page.
  const shown = blocks.filter((b) => b.visible && !b.archived);
  const links = shown.filter((b) => b.type === "link").length;
  return [
    { id: "name", title: "Add your name and bio", text: "Tell visitors who you are and what your page is about.", action: "Add a bio", open: "header", done: Boolean(header.displayName && header.bio) },
    { id: "image", title: "Add your profile image", text: "A photo or a logo, so people know they are in the right place.", action: "Add an image", open: "header", done: Boolean(header.avatarUrl) },
    { id: "socials", title: "Add your socials", text: "Show icons for the places where people already follow you.", action: "Add socials", open: "add", done: shown.some((b) => b.type === "social" && b.config.items.some((item) => !item.hidden)) },
    { id: "links", title: "Add 3 links", text: "Start with the pages you send people to most often.", action: "Add a link", open: "add", done: links >= 3 },
    { id: "design", title: "Customize your design", text: "Pick colors, a background and a font that look like you.", action: "Customize design", open: "design", done: !isDeepStrictEqual(theme, DEFAULT_THEME) },
    { id: "publish", title: "Publish your page", text: "Make your page public, then share its address.", action: "Review and publish", open: "content", done: isPublished },
  ];
}
