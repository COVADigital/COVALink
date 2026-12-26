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
  /** Confirmed sign-ups per Subscribe block. */
  signups: Record<string, TargetClicks>;
  clickDays: number;
  /** Whether the server is told visitors' countries, so rules can use them. */
  countryKnown: boolean;
  /** Whether the business card has its Save contact switch on. */
  cardSaves?: boolean;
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

const amount = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;
export const clickText = (n: number) => amount(n, "click");

/** What one press of a block is called; anything not listed is a click. */
const UNITS: Partial<Record<EditableBlockType, [column: string, one: string]>> = {
  video: ["Plays", "play"],
  music: ["Plays", "play"],
  contact: ["Saves", "save"],
  text: ["Opens", "open"],
  subscribe: ["Sign-ups", "sign-up"],
};

/** A block's count, the same on its row and in its Insights. */
export function countOf(item: EditableItem, profile: PanelProfile) {
  const [column, one] = UNITS[item.type] ?? ["Clicks", "click"];
  const all = profile.clicks[item.id] ?? { total: 0, week: 0 };
  // Opening the share menu is a click on the block, but not a play, a save or an open.
  const menu = column === "Clicks" ? undefined : profile.targets[item.id]?.share;
  const { total, week } = item.type === "subscribe" ? (profile.signups[item.id] ?? { total: 0, week: 0 }) : { total: all.total - (menu?.total ?? 0), week: all.week - (menu?.week ?? 0) };
  return { column, one, total, week, text: amount(total, one) };
}
export const hostOf = (item: EditableItem) => parseLinkUrl(item.values.url ?? "")?.hostname.replace(/^www\./, "");
