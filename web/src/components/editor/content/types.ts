import {
  AtSign,
  Contact,
  FolderClosed,
  Heading,
  Image,
  Link2,
  Mail,
  MailPlus,
  MessageCircle,
  Minus,
  MoveVertical,
  Music,
  Phone,
  Text,
  Video,
  type LucideIcon,
} from "lucide-react";
import type { EditableBlockType } from "@/features/blocks/definitions";
import { parseLinkUrl } from "@/lib/validation/url";
import type { BlockClicks } from "@/features/analytics/service";
import type { EditableItem } from "../block-items";

/** What the Content panel knows about the profile it edits. */
export interface PanelProfile {
  id: string;
  handle: string;
  /** The site's address, for links people can share. */
  origin: string;
  isPublished: boolean;
  /** Clicks per block, and how many days they are kept. */
  clicks: Record<string, BlockClicks>;
  clickDays: number;
  /** Whether the server is told visitors' countries, so rules can use them. */
  countryKnown: boolean;
}

export const TYPE_ICONS: Record<EditableBlockType, LucideIcon> = {
  link: Link2,
  collection: FolderClosed,
  heading: Heading,
  text: Text,
  divider: Minus,
  spacer: MoveVertical,
  social: AtSign,
  email: Mail,
  phone: Phone,
  contact: Contact,
  image: Image,
  video: Video,
  music: Music,
  subscribe: MailPlus,
  message: MessageCircle,
};

export const clickText = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "click" : "clicks"}`;
export const hostOf = (item: EditableItem) => parseLinkUrl(item.values.url ?? "")?.hostname.replace(/^www\./, "");
