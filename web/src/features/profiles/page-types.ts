import type { BlockType, EditableBlockType } from "@/features/blocks/definitions";
import type { LookFit } from "@/features/themes/suggest";
import { parseLinkUrl } from "@/lib/validation/url";

/**
 * What a page can be for, and what such pages usually have: the only source for
 * the question in Enhance, the guess, "What to add next", the Add window's
 * Suggested list and the looks. Fixed rules over the page's own links and blocks
 * (no trained model, nothing sent anywhere). The bio isn't read, and nothing is
 * worked out about who a person is. Title words are English only, so a miss must
 * read as a question. Private to the owner: never part of the page document.
 */

export const PAGE_TYPE_IDS = ["musician", "artist", "creator", "podcaster", "author", "beauty", "restaurant", "fitness", "services", "realestate", "nonprofit", "portfolio", "shop", "other"] as const;
export type PageType = (typeof PAGE_TYPE_IDS)[number];
export const PAGE_GOAL_IDS = ["bookings", "sell", "list", "heard", "hired", "support", "share"] as const;
export type PageGoal = (typeof PAGE_GOAL_IDS)[number];

export interface Purpose {
  type: PageType | null;
  /** Only with a type. */
  goal: PageGoal | null;
}

/** What is stored, with anything this version doesn't know read as not set. */
export function readPurpose(type: string | null, goal: string | null): Purpose {
  const known = PAGE_TYPE_IDS.find((t) => t === type) ?? null;
  return { type: known, goal: (known && PAGE_GOAL_IDS.find((g) => g === goal)) ?? null };
}

export const PAGE_GOALS: Record<PageGoal, string> = {
  bookings: "Get bookings",
  sell: "Sell",
  list: "Grow a mailing list",
  heard: "Get heard or seen",
  hired: "Get hired",
  support: "Raise support",
  share: "Share links",
};

/** Matches an address on one of these sites; "amazon.*" is any country's, and "site/path" needs that path. */
const on = (...sites: string[]) => new RegExp(`^([^/]*\\.)?(${sites.map((s) => s.replaceAll(".", "\\.").replace("*", "[a-z.]+")).join("|")})(/|$)`);
const at = (url: string) => {
  const parsed = url ? parseLinkUrl(url) : null;
  return parsed ? parsed.hostname.toLowerCase() + parsed.pathname : "";
};

/** The same sites without their music section (music.amazon.com is no shop). */
const notMusic = (sites: RegExp) => new RegExp(`^(?!music\\.)${sites.source.slice(1)}`);

const BOOKING = on("calendly.com", "cal.com", "acuityscheduling.com", "as.me", "booksy.com", "fresha.com", "vagaro.com", "styleseat.com", "treatwell.*", "setmore.com", "simplybook.me", "tidycal.com", "youcanbook.me", "mindbodyonline.com", "classpass.com");
const PODCASTS = on("podcasts.apple.com", "anchor.fm", "podbean.com", "buzzsprout.com", "overcast.fm", "pca.st", "castbox.fm", "open.spotify.com/show", "open.spotify.com/episode");
const STREAMING = on("spotify.com", "music.apple.com", "music.youtube.com", "soundcloud.com", "bandcamp.com", "deezer.com", "tidal.com", "audiomack.com", "music.amazon.*");
const VIDEO = on("youtube.com", "youtu.be", "vimeo.com", "twitch.tv", "tiktok.com", "kick.com");
const TABLES = on("opentable.*", "resy.com", "sevenrooms.com", "doordash.com", "ubereats.com", "grubhub.com", "deliveroo.*", "just-eat.*", "toasttab.com");
const LISTINGS = on("zillow.com", "realtor.com", "redfin.com", "rightmove.co.uk", "zoopla.co.uk", "idealista.*", "realestate.com.au");
const GIVING = on("donorbox.org", "justgiving.com", "givebutter.com", "every.org", "classy.org", "gofundme.com");
const STORES = notMusic(on("etsy.com", "shopify.com", "myshopify.com", "amazon.*", "ebay.*", "gumroad.com", "bigcartel.com"));
const WORK_SITES = on("behance.net", "dribbble.com", "artstation.com", "flickr.com", "500px.com", "deviantart.com");

interface Item {
  /** A question, as a miss can be wrong. */
  ask: string;
  why: string;
  /** The button. */
  action: string;
  /** What is added, empty for the owner to fill in. */
  add: Addition;
  /** Stands in where the site has `add`'s block switched off. */
  or?: Addition;
  /** The page already has it: a block type, a known site, words in a title, or a social icon. */
  types?: readonly BlockType[];
  sites?: RegExp;
  words?: RegExp;
  platforms?: readonly string[];
  goals?: readonly PageGoal[];
}

export interface Addition {
  type: EditableBlockType;
  values?: Record<string, string>;
}

const link = (title: string): Addition => ({ type: "link", values: { title } });
const card = (title: string): Addition => ({ type: "text", values: { title } });
const PRODUCT: Addition = { type: "product", values: { onPage: "true" } };

const ITEMS = {
  release: { ask: "Do you have new music out?", why: "Visitors can play it without leaving your page.", action: "Add a song", add: { type: "music" }, types: ["music", "presave"], words: /\b(new (single|album|ep|song|release|music)|out now|pre-?save)\b/i, goals: ["heard"] },
  dates: { ask: "Are you playing live?", why: "A link to your dates and tickets often helps.", action: "Add your dates", add: link("Tour dates"), sites: on("bandsintown.com", "songkick.com", "ticketmaster.*", "eventbrite.*", "dice.fm", "seetickets.com"), words: /\b(tour|dates|tickets?|gigs?|shows|concerts?)\b/i, goals: ["heard"] },
  streaming: { ask: "Where can people stream your music?", why: "A link to your artist page lets them follow you there.", action: "Add a streaming link", add: link("Stream my music"), sites: STREAMING, words: /\b(stream|listen)\b/i, platforms: ["spotify", "soundcloud"], goals: ["heard"] },
  merch: { ask: "Do you sell merch?", why: "A product shows its photo and price on your page.", action: "Add a product", add: PRODUCT, types: ["product"], sites: STORES, words: /\b(merch|shop|store)\b/i, goals: ["sell"] },
  newsletter: { ask: "Do you have a mailing list?", why: "It reaches people even when a social site doesn't.", action: "Add a sign-up", add: { type: "subscribe" }, or: link("Join my newsletter"), types: ["subscribe"], sites: on("substack.com", "beehiiv.com", "eepurl.com", "mailchi.mp", "convertkit.com", "kit.com"), words: /\b(newsletter|mailing list|email list)\b/i, goals: ["list"] },
  presskit: { ask: "Do you have a press kit?", why: "Venues and journalists may ask for one.", action: "Add your press kit", add: link("Press kit"), words: /\b(press|epk|media kit)\b/i },
  work: { ask: "Which piece shows your best work?", why: "A picture often helps people see what you do.", action: "Add a picture", add: { type: "image" }, types: ["image", "video"], sites: WORK_SITES, words: /\b(portfolio|gallery|(?<!support )my work)\b/i, platforms: ["behance", "dribbble"], goals: ["heard", "hired"] },
  commissions: { ask: "Do you take commissions?", why: "Saying whether you are open for work saves people asking.", action: "Add a commissions note", add: card("Commissions"), words: /\bcommissions?\b/i, goals: ["bookings", "hired"] },
  product: { ask: "Do you sell anything?", why: "A product shows its photo and price on your page.", action: "Add a product", add: PRODUCT, types: ["product"], sites: STORES, words: /\b(shop|store|best ?sellers?)\b/i, goals: ["sell"] },
  contact: { ask: "Can people reach you from here?", why: "A clear way to get in touch often helps.", action: "Add a way to reach you", add: { type: "message" }, or: { type: "email" }, types: ["message", "contact", "email", "phone"], sites: on("wa.me", "whatsapp.com", "t.me"), words: /\b(contact|e-?mail(?! (list|newsletter))|get in touch|enquir|inquir)/i, platforms: ["whatsapp", "telegram"] },
  email: { ask: "Can people email you from here?", why: "Employers need a way to reach you.", action: "Add your email", add: { type: "email" }, types: ["email", "contact", "message"], words: /\b(contact|e-?mail(?! (list|newsletter))|get in touch)\b/i, goals: ["hired"] },
  video: { ask: "What is your newest video?", why: "Visitors can watch it without leaving your page.", action: "Add a video", add: { type: "video" }, types: ["video"], sites: VIDEO, goals: ["heard"] },
  schedule: { ask: "When do you go live?", why: "A schedule with your time zone helps people far away join in.", action: "Add your schedule", add: card("Schedule"), words: /\b(schedule|stream times|live (on|every|at))\b/i },
  community: { ask: "Do your followers have a place to talk?", why: "A community link keeps them close between posts.", action: "Add your community", add: link("Join the community"), sites: on("discord.gg", "discord.com", "reddit.com", "t.me"), words: /\b(community|discord)\b/i, platforms: ["discord", "reddit", "telegram"] },
  support: { ask: "Can people support your work?", why: "A link to where they can often helps.", action: "Add a support link", add: link("Support my work"), sites: on("patreon.com", "ko-fi.com", "buymeacoffee.com", "paypal.me", "cash.app", "venmo.com"), words: /\b(support|donat\w*|tip jar|tips|membership)\b/i, goals: ["support"] },
  sponsors: { ask: "Do brands work with you?", why: "A separate address keeps their messages apart.", action: "Add a contact for brands", add: { type: "email", values: { label: "Work with me" } }, words: /\b(sponsor\w*|collab\w*|brands?|work with|media kit)\b/i, goals: ["hired"] },
  episode: { ask: "What is your latest episode?", why: "Visitors can play it without leaving your page.", action: "Add an episode", add: { type: "music" }, types: ["music"], words: /\b(episode|ep\.? ?\d+)\b/i, goals: ["heard"] },
  listening: { ask: "Where can people follow the show?", why: "People often stay with the podcast app they already use.", action: "Add a listening link", add: link("Follow the show"), sites: PODCASTS, words: /\b(listen|podcast|follow the show)\b/i, goals: ["heard"] },
  guest: { ask: "Do you take guests or sponsors?", why: "Saying how to reach you about it saves them searching.", action: "Add a contact for guests", add: { type: "email", values: { label: "Guests and sponsors" } }, words: /\b(guests?|sponsor\w*|advertis\w*)\b/i },
  book: { ask: "What is your latest book?", why: "A product shows its cover and where to buy it.", action: "Add your book", add: PRODUCT, types: ["product"], sites: notMusic(on("goodreads.com", "bookshop.org", "amazon.*", "waterstones.com", "barnesandnoble.com")), words: /\b(novel|paperback|hardcover|kindle|audiobook|memoir|(my|the|our|new|latest|read|order) book)\b/i, goals: ["sell", "heard"] },
  otherbooks: { ask: "Do you have other books?", why: "A collection keeps them together under one title.", action: "Add a collection", add: { type: "collection", values: { title: "My books" } }, types: ["collection"], words: /\bbooks\b/i },
  events: { ask: "Do you hold events?", why: "A link to what is coming up often helps.", action: "Add your events", add: link("Events"), sites: on("eventbrite.*", "meetup.com", "lu.ma"), words: /\b(events?|readings?|workshops?|what's on)\b/i },
  press: { ask: "Who should journalists contact?", why: "A press address saves them searching.", action: "Add a press contact", add: { type: "email", values: { label: "Press enquiries" } }, words: /\b(press|media)\b/i },
  booking: { ask: "Do you take bookings?", why: "A booking link saves people asking.", action: "Add a booking link", add: link("Book now"), sites: BOOKING, words: /\b(book (now|online|a|an|your|with)|booking|appointments?|free trial|classes)\b/i, goals: ["bookings"] },
  quote: { ask: "Can people book a call or ask for a quote?", why: "A link for it saves people searching.", action: "Add a booking link", add: link("Book a call"), sites: BOOKING, words: /\b(book (now|online|a|an|your|with)|booking|quotes?|estimates?|consult\w*|free call)\b/i, goals: ["bookings", "hired"] },
  prices: { ask: "Do you list your prices?", why: "It saves people asking.", action: "Add your prices", add: card("Prices"), words: /\b(prices?|pricing|rates|price list|membership)\b/i },
  photos: { ask: "Do you have photos of your work?", why: "Pictures often help people choose.", action: "Add a photo", add: { type: "image" }, types: ["image"], words: /\b(photos?|gallery|portfolio|before and after)\b/i },
  reviews: { ask: "Have people reviewed you?", why: "A link to your reviews lets visitors read them where they were written.", action: "Add a reviews link", add: link("Read my reviews"), sites: on("trustpilot.com", "yelp.*", "tripadvisor.*", "g.page"), words: /\b(reviews?|testimonials?)\b/i },
  location: { ask: "Can people find where you are?", why: "A map link gives them directions.", action: "Add your location", add: link("Find us"), sites: on("maps.google.*", "google.*/maps", "maps.app.goo.gl", "maps.apple.com"), words: /\b(location|directions|find (us|me)|address|map)\b/i },
  menu: { ask: "Can people reserve, order or see your menu?", why: "A link saves visitors searching for it.", action: "Add your menu", add: link("Menu"), sites: TABLES, words: /\b(menu|order|reserve|reservations?|book a table|takeaway|takeout)\b/i, goals: ["bookings", "sell"] },
  hours: { ask: "Do you list your opening hours?", why: "It saves people a call.", action: "Add your hours", add: card("Opening hours"), words: /\b(hours|open(ing)? (times|daily|every))\b/i },
  credentials: { ask: "Do you have qualifications to show?", why: "They often help people decide to trust you.", action: "Add your qualifications", add: card("Qualifications"), words: /\b(qualifi\w*|certifi\w*|credentials?|accredited)\b/i },
  offers: { ask: "Do you say what you offer?", why: "A short list of services answers it at a glance.", action: "Add your services", add: card("Services"), words: /\b(services?|packages|what (i|we) (do|offer))\b/i },
  listing: { ask: "What is your newest listing?", why: "A link takes people straight to the details.", action: "Add a listing", add: link("Newest listing"), sites: LISTINGS, words: /\b(listings?|properties|homes? for sale|for rent)\b/i, goals: ["heard", "sell"] },
  valuation: { ask: "Do you offer valuations?", why: "Someone thinking of selling can start there.", action: "Add a valuation link", add: link("What is your home worth?"), words: /\b(valuations?|(home|house|property) worth|apprais\w*)\b/i, goals: ["bookings"] },
  brokerage: { ask: "Do you show your license and brokerage?", why: "Many places require it in advertising, so check your local rules.", action: "Add license details", add: card("License and brokerage"), words: /\b(licen[cs]e\w*|broker\w*)\b/i },
  donate: { ask: "Can people donate from here?", why: "A donate link saves people searching.", action: "Add a donate link", add: link("Donate"), sites: GIVING, words: /\b(donat\w*|give now|give today)\b/i, goals: ["support"] },
  volunteer: { ask: "Do you need volunteers?", why: "Some people would rather give time.", action: "Add a volunteer link", add: link("Volunteer"), words: /\b(volunteer\w*|get involved)\b/i, goals: ["support"] },
  campaign: { ask: "Are you running a campaign?", why: "A link to it shows what support pays for.", action: "Add your campaign", add: link("Our campaign"), words: /\b(campaign|petition|appeal)\b/i, goals: ["support", "heard"] },
  cv: { ask: "Do you have a CV or portfolio to link?", why: "Employers often ask for one.", action: "Add your CV", add: link("My CV"), sites: WORK_SITES, words: /\b(cv|resume|curriculum|portfolio)\b|r[eé]sum[eé]/i, platforms: ["behance", "dribbble"], goals: ["hired"] },
  projects: { ask: "Which projects show what you can do?", why: "Three to five good ones are enough to start.", action: "Add a project", add: link("My best project"), words: /\b(projects?|case stud(y|ies))\b/i, goals: ["hired", "heard"] },
  network: { ask: "Are you on LinkedIn or GitHub?", why: "Employers often check there.", action: "Add your profile", add: link("LinkedIn"), sites: on("linkedin.com", "github.com", "gitlab.com"), words: /\b(linkedin|github)\b/i, platforms: ["linkedin", "github"], goals: ["hired"] },
  shipping: { ask: "Do you say how shipping works?", why: "It saves buyers asking.", action: "Add shipping details", add: card("Shipping and returns"), words: /\b(shipping|delivery|returns|faqs?)\b/i },
  favorite: { ask: "What should people see first?", why: "Start with the one link you most want them to open.", action: "Add a link", add: { type: "link" }, types: ["link", "product", "music", "video", "image", "presave", "collection"] },
  socials: { ask: "Where else are you?", why: "A row of icons takes little room.", action: "Add social icons", add: { type: "social" }, types: ["social"] },
} satisfies Record<string, Item>;
type ItemId = keyof typeof ITEMS;

interface TypeInfo {
  label: string;
  /** "This looks like …" */
  page: string;
  /** What such pages usually have; the first belongs at the top. */
  items: readonly [ItemId, ...ItemId[]];
  /** The look to start from; null leaves it to the photo. */
  look: LookFit | null;
}

const PLAIN = { fonts: ["inter", "manrope", "dm-sans"], radii: ["none", "sm", "md"], variants: ["fill", "outline"] } as const;

export const PAGE_TYPES: Record<PageType, TypeInfo> = {
  musician: { label: "Music", page: "a music page", items: ["release", "dates", "streaming", "merch", "newsletter", "presskit"], look: { reason: "Suits a music page", fonts: ["space-grotesk", "bricolage-grotesque", "fraunces", "playfair-display"], radii: ["lg", "full"], variants: ["fill", "glass"] } },
  artist: { label: "Art or photography", page: "an art or photography page", items: ["work", "commissions", "product", "contact"], look: { reason: "Suits an art page", fonts: ["inter", "dm-sans", "manrope"], radii: ["none", "sm"], variants: ["outline"] } },
  creator: { label: "Videos or streaming", page: "a video page", items: ["video", "schedule", "community", "support", "sponsors"], look: { reason: "Suits a video page", fonts: ["space-grotesk", "bricolage-grotesque", "nunito", "manrope"], radii: ["lg", "full"], variants: ["fill"] } },
  podcaster: { label: "A podcast", page: "a podcast page", items: ["episode", "listening", "newsletter", "guest"], look: { reason: "Suits a podcast page", fonts: ["bricolage-grotesque", "space-grotesk", "manrope"], radii: ["md", "lg", "full"], variants: ["fill"] } },
  author: { label: "Books or writing", page: "a writer's page", items: ["book", "newsletter", "otherbooks", "events", "press"], look: { reason: "Suits a writer's page", fonts: ["lora", "dm-serif", "fraunces", "playfair-display"], radii: ["none", "sm"], variants: ["outline"] } },
  beauty: { label: "Hair, beauty or tattoo", page: "a beauty page", items: ["booking", "prices", "photos", "reviews", "location"], look: { reason: "Suits a beauty page", fonts: ["playfair-display", "fraunces", "lora", "nunito"], radii: ["lg", "full"], variants: ["soft", "fill"] } },
  restaurant: { label: "A restaurant or cafe", page: "a restaurant page", items: ["menu", "hours", "location", "reviews", "events"], look: { reason: "Suits a restaurant", fonts: ["fraunces", "lora", "dm-serif", "dm-sans"], radii: ["sm", "md"], variants: ["fill", "outline"] } },
  fitness: { label: "Fitness or wellness", page: "a fitness page", items: ["booking", "prices", "location", "credentials"], look: { reason: "Suits a fitness page", fonts: ["manrope", "inter", "space-grotesk"], radii: ["md", "lg"], variants: ["fill"] } },
  services: { label: "Coaching, consulting or a trade", page: "a business page", items: ["quote", "offers", "reviews", "contact"], look: { reason: "Suits a business page", ...PLAIN } },
  realestate: { label: "Real estate", page: "a real estate page", items: ["listing", "valuation", "reviews", "brokerage", "contact"], look: { reason: "Suits a real estate page", fonts: ["lora", "playfair-display", "inter"], radii: ["none", "sm"], variants: ["fill", "outline"] } },
  nonprofit: { label: "A charity or cause", page: "a charity page", items: ["donate", "volunteer", "campaign", "events", "newsletter"], look: { reason: "Suits a charity page", fonts: ["inter", "manrope", "nunito"], radii: ["md", "lg"], variants: ["fill"] } },
  portfolio: { label: "Finding work or a portfolio", page: "a portfolio page", items: ["cv", "projects", "network", "email"], look: { reason: "Suits a work page", ...PLAIN } },
  shop: { label: "A shop", page: "a shop page", items: ["product", "shipping", "reviews", "contact"], look: { reason: "Suits a shop", fonts: ["inter", "dm-sans", "manrope", "nunito"], radii: ["sm", "md"], variants: ["fill"] } },
  other: { label: "Personal or other", page: "a personal page", items: ["favorite", "socials", "contact"], look: null },
};

/** A site that only one kind of page tends to link to counts twice: a guess needs two. */
const SIGNS: [RegExp, PageType, number][] = [
  [PODCASTS, "podcaster", 1],
  [STREAMING, "musician", 1],
  [VIDEO, "creator", 1],
  [STORES, "shop", 1],
  [WORK_SITES, "artist", 1],
  [on("medium.com", "substack.com", "wordpress.com", "blogspot.com", "goodreads.com"), "author", 1],
  [on("github.com", "gitlab.com", "linkedin.com"), "portfolio", 1],
  [on("booksy.com", "styleseat.com", "treatwell.*"), "beauty", 2],
  [on("mindbodyonline.com", "classpass.com"), "fitness", 2],
  [TABLES, "restaurant", 2],
  [LISTINGS, "realestate", 2],
  [on("donorbox.org", "givebutter.com", "every.org", "classy.org"), "nonprofit", 2],
];
const BLOCK_SIGNS: Partial<Record<BlockType, PageType>> = { music: "musician", presave: "musician", video: "creator", product: "shop" };

/** What the page seems to be for: the clear winner among its links and blocks, or null. */
export function guessPageType(links: readonly { url: string }[], types: readonly BlockType[]): PageType | null {
  const signs = new Map<PageType, number>();
  const count = (type: PageType, weight: number) => signs.set(type, (signs.get(type) ?? 0) + weight);
  for (const { url } of links) {
    const sign = SIGNS.find(([sites]) => sites.test(at(url)));
    if (sign) count(sign[1], sign[2]);
  }
  for (const type of types) {
    const sign = BLOCK_SIGNS[type];
    if (sign) count(sign, 1);
  }
  const [first, second] = [...signs].sort(([, a], [, b]) => b - a);
  return first && first[1] >= 2 && first[1] !== second?.[1] ? first[0] : null;
}

const GOAL_ITEM: Partial<Record<PageGoal, ItemId>> = { bookings: "booking", sell: "product", list: "newsletter", hired: "cv", support: "support" };

/** What a page of this kind usually has, most important first: what serves the goal comes before the rest. */
function itemsFor({ type, goal }: Purpose): (Item & { id: ItemId })[] {
  const read = (id: ItemId): Item & { id: ItemId } => ({ id, ...ITEMS[id] });
  const items = PAGE_TYPES[type ?? "other"].items.map(read);
  const serves = goal ? items.filter((i) => i.goals?.includes(goal)) : [];
  const extra = goal && serves.length === 0 ? GOAL_ITEM[goal] : undefined;
  return [...(extra ? [read(extra)] : serves), ...items.filter((i) => !serves.includes(i))];
}

/** Whether the site has this kind of block switched on. */
type Can = (type: EditableBlockType) => boolean;
const additionOf = (item: Item, can: Can): Addition => (item.or && !can(item.add.type) ? item.or : item.add);

const USUAL: readonly EditableBlockType[] = ["message", "social", "image", "video", "music", "presave", "subscribe"];

/** The kinds of block for the Add window's Suggested list. */
export function suggestedBlocks(purpose: Purpose, can: Can): EditableBlockType[] {
  const own = purpose.type ? itemsFor(purpose).map((i) => additionOf(i, can).type) : [];
  return [...new Set([...own, ...USUAL])];
}

/** A block visitors see, as the suggestions read it. */
export interface PageBlock {
  id: string;
  type: BlockType;
  title: string;
  url: string;
  /** In the page's own list, not in a collection or on the shop only. */
  top: boolean;
}

export interface Suggestion {
  id: string;
  title: string;
  text: string;
  action: string;
  /** A block to move to the top, or one to add. */
  move?: string;
  add?: Addition & { top: boolean };
}

/** Blocks that lead into others, so they don't count as what visitors open first. */
const QUIET: readonly BlockType[] = ["social", "text", "heading", "divider", "spacer"];
/** More visible links than this and a collection is suggested. */
const MANY_LINKS = 12;
const MAX_SUGGESTIONS = 3;
const ORDINALS = ["second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** Up to three things to add or move next. `blocks` are the ones visitors see, in page order. */
export function suggestNext({ purpose, blocks, socials, can, room }: { purpose: Purpose; blocks: readonly PageBlock[]; /** Platforms among the social icons. */ socials: readonly string[]; can: Can; /** How many more blocks fit. */ room: number }): Suggestion[] {
  const matches = (item: Item, b: PageBlock) => Boolean(item.types?.includes(b.type) || item.sites?.test(at(b.url)) || item.words?.test(b.title));
  const has = (item: Item) => blocks.some((b) => matches(item, b)) || Boolean(item.platforms?.some((p) => socials.includes(p)));
  const items = itemsFor(purpose);
  const out: Suggestion[] = [];

  const row = blocks.filter((b) => b.top && !QUIET.includes(b.type));
  // On a page for anything, no block is known to matter more than another.
  const place = items[0].id === "favorite" ? -1 : row.findIndex((b) => matches(items[0], b));
  if (place > 0) {
    const name = row[place].title.trim();
    out.push({ id: "move", title: name ? `Move “${name}” to the top?` : "Move your most important block to the top?", text: `It's ${ORDINALS[place - 1] ?? `number ${place + 1}`} now. Putting what matters most first often helps.`, action: "Move to the top", move: row[place].id });
  }
  const links = blocks.filter((b) => b.type === "link").length;
  if (room > 0 && links > MANY_LINKS && !blocks.some((b) => b.type === "collection")) {
    out.push({ id: "tidy", title: "Group some of your links?", text: `Your page has ${links} links. A collection keeps related ones together.`, action: "Add a collection", add: { type: "collection", top: false } });
  }
  for (const [i, item] of items.entries()) {
    if (out.length >= MAX_SUGGESTIONS || out.filter((s) => s.add).length >= room) break;
    if (!has(item)) out.push({ id: item.id, title: item.ask, text: item.why, action: item.action, add: { ...additionOf(item, can), top: i === 0 } });
  }
  return out;
}

/** The list with one block moved and new ones added: at the top, below social icons and an opening text, or at the end. */
export function arrange<T extends { id: string; type: BlockType }>(list: readonly T[], { move, top = [], end = [] }: { move?: string; top?: readonly T[]; end?: readonly T[] }): T[] {
  const rest = list.filter((b) => b.id !== move);
  const first = rest.findIndex((b) => b.type !== "social" && b.type !== "text");
  const at = first < 0 ? rest.length : first;
  return [...rest.slice(0, at), ...list.filter((b) => b.id === move), ...top, ...rest.slice(at), ...end];
}
