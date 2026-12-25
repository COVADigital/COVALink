import {
  AtSign,
  Contact,
  Disc3,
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
  ShoppingBag,
  Text,
  Video,
  type LucideIcon,
} from "lucide-react";
import type { EditableBlockType } from "@/features/blocks/definitions";
import { parseLinkUrl } from "@/lib/validation/url";
import type { BlockClicks, TargetClicks } from "@/features/analytics/service";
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
  /** Presses of a part of a block (a social icon by its position, `share`), by block id. */
  targets: Record<string, Record<string, TargetClicks>>;
  /** Presses of the top bar's buttons (`share`, `message`, `subscribe`). */
  topBar: Record<string, TargetClicks>;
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
  product: ShoppingBag,
  presave: Disc3,
};

export const clickText = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "click" : "clicks"}`;
export const hostOf = (item: EditableItem) => parseLinkUrl(item.values.url ?? "")?.hostname.replace(/^www\./, "");
