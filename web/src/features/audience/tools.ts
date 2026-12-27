/** The tools under "Tools to grow your audience". A new tool is one entry here and one drawing in components/audience/tool-art.tsx. */

/** What the rules look at: the draft as the editor shows it. */
export interface ToolPage {
  blocks: readonly { type: string; visible: boolean; archived?: unknown; config?: object }[];
  subscribeButton: boolean;
  messages: boolean;
}

/** An unfinished draft stands in for the saved one, as in the editor. */
export function toolPage(profile: {
  draft: { blocks: ToolPage["blocks"]; settings: { subscribeButton: boolean } };
  incomplete?: { blocks?: ToolPage["blocks"]; subscribeButton?: boolean } | null;
}): Omit<ToolPage, "messages"> {
  return {
    blocks: profile.incomplete?.blocks ?? profile.draft.blocks,
    subscribeButton: profile.incomplete?.subscribeButton ?? profile.draft.settings.subscribeButton,
  };
}

/** A block that is archived or switched off isn't on the page. */
const has = (page: Pick<ToolPage, "blocks">, ...types: string[]) => page.blocks.some((b) => types.includes(b.type) && b.visible && !b.archived);
const locksByEmail = (page: Pick<ToolPage, "blocks">) => page.blocks.some((b) => (b.config as { lock?: string } | undefined)?.lock === "email" && b.visible && !b.archived);
export const collectsSubscribers = (page: Omit<ToolPage, "messages">) => page.subscribeButton || has(page, "subscribe") || locksByEmail(page);

/** The button's label and where it goes, under the profile's dashboard address. */
type Target = [label: string, path: string];
const setUp = (on: boolean, add: string, manage: string): Target => (on ? ["Manage", manage] : ["Set up", add]);
const block = (...types: string[]) => (page: ToolPage) => setUp(has(page, ...types), "?open=add", "?open=content");

const TOOLS = [
  {
    id: "subscribe",
    title: "Collect subscribers",
    text: "Let visitors leave their email address. Each one confirms it before joining your list.",
    target: (page: ToolPage) => setUp(collectsSubscribers(page), "?open=add", has(page, "subscribe") || locksByEmail(page) ? "?open=content" : "?open=header"),
  },
  {
    id: "messages",
    title: "Get messages",
    text: "Visitors write to you from your page, and you answer from your inbox here.",
    target: (page: ToolPage) => setUp(page.messages, "/messages/configure", "/messages"),
  },
  { id: "card", title: "Business card", text: "A card with a QR code that brings the people you meet to your page.", target: (): Target => ["Open", "/card"] },
  { id: "lock", title: "Lock a link", text: "Ask for a code, a password, an email address or an age before a link opens.", target: (): Target => ["Open editor", "?open=content"] },
  {
    id: "shop",
    title: "Add a shop",
    text: "Show products with photos and prices that link to the stores selling them.",
    target: (page: ToolPage) => setUp(has(page, "product"), "/shop", "/shop"),
  },
  { id: "contact", title: "Share your contact card", text: "Visitors save your name, phone and email to their contacts in one tap.", target: block("contact") },
  { id: "social", title: "Show your socials", text: "Icons that take visitors to the places where they can follow you.", target: block("social") },
  { id: "media", title: "Add video or music", text: "Play a video, a song or a playlist right on your page.", target: block("video", "music") },
  { id: "short-links", title: "Short links", text: "Turn a long address into a short one, and see how often it is opened.", target: (): Target => ["Open", "/short-links"] },
  { id: "media-kit", title: "Media kit", text: "One page about you, your audience and your rates, ready to send to brands.", target: (): Target => ["Open", "/media-kit"] },
] as const;

export type ToolId = (typeof TOOLS)[number]["id"];
export interface GrowthTool {
  id: ToolId;
  title: string;
  text: string;
  action: string;
  href: string;
}

/** The cards for a profile, without the tools the administrator has turned off. */
export function growthTools(profileId: string, page: ToolPage, off: readonly ToolId[] = []): GrowthTool[] {
  return TOOLS.filter((t) => !off.includes(t.id)).map(({ id, title, text, target }) => {
    const [action, path] = target(page);
    return { id, title, text, action, href: `/dashboard/profiles/${profileId}${path}` };
  });
}
