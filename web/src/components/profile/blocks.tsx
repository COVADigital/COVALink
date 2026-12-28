import type { ComponentType, CSSProperties, ReactNode } from "react";
import type { Block } from "@/features/blocks/block";
import {
  isRenderableBlockType,
  type BlockConfig,
  type RenderableBlockType,
  type SongSize,
} from "@/features/blocks/definitions";
import { clickPath, itemClickPath, SHARED_LINK, socialClickPath, SOURCE_PARAM } from "@/features/analytics/paths";
import { mailtoHref, telHref } from "@/features/blocks/contact-points";
import { parseEmbed, withPlayerId, type EmbedInfo } from "@/features/blocks/embeds";
import { getSocialPlatform, socialDestination, socialLinkName } from "@/features/blocks/social-platforms";
import { socialInk, type SocialLook } from "@/features/themes/social";
import { vcardDataUrl, vcardFileNames, vcardPath } from "@/features/blocks/vcard";
import { stillUrl } from "@/features/media/layout.mjs";
import { Markdown, type MarkdownLinkProps } from "@/lib/markdown";
import { isMediaUrl } from "@/lib/validation/media";
import { consentText, unlockConsentText } from "@/features/audience/consent";
import type { LinkLock, NameAsk } from "@/features/blocks/link-options";
import { faceName, isLockedKind, lockedTitle, type LockedKind } from "@/features/blocks/title";
import { lockOf, matchingRule, personalize, shownTo, type Visitor } from "@/features/blocks/visibility";
import { powerUpsOf } from "@/features/blocks/power-ups";
import { releaseDay, serviceKey, serviceName } from "@/features/blocks/presave";
import { takesSignups } from "@/features/presave-notify/rules";
import { shownCover } from "@/features/media/cover-fields";
import { productOnPage } from "@/features/shop/products";
import { Carousel } from "./carousel";
import { EmbedPlayer } from "./embed-player";
import { LINK_ICON_COMPONENTS } from "./link-icons";
import { LockedLink } from "./locked-link";
import { MessageButton, type MessagePlace } from "./message-button";
import { ShareMenu, type Shared } from "./page-share";
import { LockedItem } from "./locked-item";
import { ImageFigure, Picture } from "./picture";
import { ProductItem } from "./shop";
import { withoutOptions } from "@/features/shop/products";
import type { Press } from "./press";
import { PressLink } from "./press-link";
import { PreSave } from "./presave";
import { ContactCard, TextCard } from "./sheet-blocks";
import { SocialMark, socialBrandColor } from "./social-mark";
import { SubscribeForm } from "./subscribe-form";

/**
 * Block renderers shared by the public page and the editor preview.
 * Only reviewed types have a renderer (`RENDERABLE_BLOCK_TYPES`); the
 * map is typed over that set, so other stored types can't reach the page.
 * Pure and client-safe: no server-only imports.
 */

/** The live page, for its share buttons: its address and its profile's id. */
export interface SharePlace {
  pageUrl: string;
  profileId: string;
}

export interface RenderContext {
  mode: "public" | "preview";
  /** Adds a share menu to links and contact buttons. */
  share?: SharePlace;
  openLinksInNewTab: boolean;
  /**
   * Public page only: the live profile's id. Link blocks then point at the
   * tracked `/go/{profileId}/{blockId}` redirect, social items at
   * `/go/{profileId}/{blockId}/{index}` and contact cards at
   * `/api/vcard/{profileId}/{blockId}`, linked images at the same
   * `/go/{profileId}/{blockId}` as link blocks. Without it (and always in the
   * preview) links are direct and the contact card is built in the browser.
   */
  clickTrackingProfileId?: string;
  /** The theme's social style, used by social blocks set to `inherit` (`theme.social.style`). */
  socialStyle?: "icon" | "pill";
  /** The theme's social icon color and outline (`theme.social`). */
  socialLook?: SocialLook;
  /** The profile's display name, quoted in the Subscribe block's consent line. */
  displayName?: string;
  /**
   * Subscribe blocks and the Subscribe button at the top are rendered only when
   * true (email is configured and the operator allows them), inert in the preview.
   */
  subscribeLive?: boolean;
  /** Set while pre-saves can offer Get Notified. `news`: the page can have an email list too. */
  notify?: { news: boolean };
  /** The pre-saves taking those sign-ups now. `ProfileBlocks` sets it. */
  notifyIds?: ReadonlySet<string>;
  /** What Message blocks open. Without it they aren't drawn. */
  message?: MessagePlace;
  /** Who is looking, for link rules. Without it (the preview, until "View as" sets one) no rule applies. */
  visitor?: Visitor;
  /** The time schedules are checked against. The public page passes the request's time. */
  now: number;
  /** The one block whose pop-up opens on arrival. `ProfileBlocks` sets it, on the public page only. */
  autoOpenId?: string;
}

export interface BlockRendererProps<T extends RenderableBlockType> {
  block: Extract<Block, { type: T }>;
  config: BlockConfig<T>;
  ctx: RenderContext;
}

/**
 * Outbound link policy for blocks and Markdown links (validated at write
 * time). Published link blocks go through the `/go` redirect; Markdown links
 * and the preview stay direct and untracked. Preview links always open a new
 * tab so the editor isn't navigated away.
 */
export function linkProps(ctx: RenderContext): MarkdownLinkProps {
  return ctx.openLinksInNewTab || ctx.mode === "preview"
    ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" }
    : { rel: "noopener nofollow ugc" };
}

/** The press to count for a block: public page only, never in the editor preview. */
function pressOf(ctx: RenderContext, blockId: string): Press | undefined {
  return ctx.mode === "public" && ctx.clickTrackingProfileId ? { profileId: ctx.clickTrackingProfileId, blockId } : undefined;
}

/** What the share button of a pop-up sheet shares: the block's place on the page. */
function sharedPlace(ctx: RenderContext, blockId: string, name: string): Shared | undefined {
  return ctx.share && { name, pageUrl: ctx.share.pageUrl, url: `${ctx.share.pageUrl}#profile-block-${blockId}`, preview: ctx.mode === "preview" };
}

function linkBlockHref(block: { id: string }, url: string, ctx: RenderContext, rule?: number): string {
  if (ctx.mode !== "public" || !ctx.clickTrackingProfileId) return url;
  return clickPath(ctx.clickTrackingProfileId, block.id, rule);
}

/**
 * A link or contact button with its share menu. `path` is a link's own counted
 * address; without it (a locked link, a contact button) its place on the page
 * is shared, so a locked link's address never leaves the server.
 */
function WithShare({ blockId, name, image, path, ctx, children }: { blockId: string; name: string; image?: string; path?: string; ctx: RenderContext; children: ReactNode }) {
  if (!ctx.share) return children;
  const page = ctx.share.pageUrl;
  return (
    <div className="pp-link">
      {children}
      <ShareMenu
        item={{ name, image: isMediaUrl(image) ? stillUrl(image) : undefined, pageUrl: page, url: path ? new URL(path, page).toString() : `${page}#profile-block-${blockId}`, preview: ctx.mode === "preview" }}
        press={pressOf(ctx, blockId)}
      />
    </div>
  );
}

/** What an email lock's form asks, and the consent line it shows: the same wording the server stores. */
function emailAsk(config: { lock?: LinkLock; lockName?: NameAsk }, ctx: RenderContext) {
  const name = config.lockName ?? "required";
  return config.lock === "email" ? { name, consent: unlockConsentText(ctx.displayName ?? "", name) } : undefined;
}

/** The picture, icon and text inside a link. A card always shows a picture area, so a grid stays even. */
function LinkFace({ config, card }: { config: BlockConfig<"link">; card: boolean }) {
  const Icon = config.icon ? LINK_ICON_COMPONENTS[config.icon] : null;
  const image = isMediaUrl(config.thumbnail) ? (
    <Picture className="pp-thumb" src={config.thumbnail} alt="" loading="lazy" decoding="async" />
  ) : Icon ? (
    <span className="pp-thumb pp-thumb-icon" aria-hidden="true">
      <Icon />
    </span>
  ) : card ? (
    <span className="pp-thumb pp-thumb-icon" aria-hidden="true">
      <LINK_ICON_COMPONENTS.globe />
    </span>
  ) : null;
  return (
    <>
      {image}
      <span className="pp-btn-label">
        <span className="pp-btn-title">{config.title}</span>
        {config.description && <span className="pp-btn-desc">{config.description}</span>}
      </span>
    </>
  );
}

/**
 * A link as a button or, when featured or inside a grid, carousel or showcase
 * collection, as a card. A rule can change its title and address for this
 * visitor. A locked link carries no address at all.
 */
const LinkRenderer = ({ block, config: stored, ctx, card: inCards = false }: BlockRendererProps<"link"> & { card?: boolean }) => {
  const match = ctx.visitor && matchingRule(stored.rules, ctx.visitor);
  const config = match?.rule.then === "change" ? { ...stored, title: match.rule.title || stored.title, url: match.rule.url || stored.url } : stored;
  const rule = config === stored ? undefined : match?.index;
  // A featured link needs a picture; without one it stays a button.
  const card = inCards || (config.layout === "featured" && isMediaUrl(config.thumbnail));
  // A featured link on its own sits inset in its card; the cards of a grid, carousel or showcase fill theirs.
  const className = card ? (inCards ? "pp-btn pp-card" : "pp-btn pp-card pp-feature") : config.thumbnail || config.icon ? "pp-btn pp-btn-media" : "pp-btn";
  const face = <LinkFace config={config} card={card} />;
  const link = config.lock ? (
    <LockedLink
      profileId={ctx.mode === "public" ? ctx.clickTrackingProfileId : undefined}
      blockId={block.id}
      rule={rule}
      title={config.title}
      lock={config.lock}
      email={emailAsk(config, ctx)}
      age={config.lockAge}
      note={config.lockNote}
      className={className}
      newTab={ctx.openLinksInNewTab}
    >
      {face}
    </LockedLink>
  ) : (
    <a className={className} href={linkBlockHref(block, config.url, ctx, rule)} {...linkProps(ctx)}>
      {face}
    </a>
  );
  // The link as everyone gets it: a rule fits this visitor, not the person they share it with.
  const path = ctx.share && !config.lock ? `${clickPath(ctx.share.profileId, block.id)}?${SOURCE_PARAM}=${SHARED_LINK}` : undefined;
  return (
    <WithShare blockId={block.id} name={config.title} image={config.thumbnail} path={path} ctx={ctx}>
      {link}
    </WithShare>
  );
};

/**
 * A Music Pre-save. Only what the browser needs is handed to it: on the public page its buttons are `/go` paths
 * (none while locked), so no service address is in the page. The server's markup and `/go` use the same release
 * instant.
 */
const PreSaveRenderer = ({ block, config, ctx, card = false }: BlockRendererProps<"presave"> & { card?: boolean }) => {
  const match = ctx.visitor && matchingRule(config.rules, ctx.visitor);
  const ruled = match?.rule.then === "change" ? match.rule.title : "";
  const title = ruled || config.title;
  const releasedTitle = ruled || config.releasedTitle || config.title;
  const profileId = ctx.mode === "public" ? ctx.clickTrackingProfileId : undefined;
  const services = config.services.flatMap((row) => {
    if (row.hidden || !row.url) return [];
    const key = serviceKey(row);
    const addresses = profileId
      ? { href: config.lock ? undefined : itemClickPath(profileId, block.id, key) }
      : ctx.mode === "preview"
        ? { href: row.url, releasedHref: row.releasedUrl }
        : {};
    return [{ key, service: row.service, name: serviceName(row), label: row.label, ...addresses }];
  });
  const releaseAt = Date.parse(config.releaseAt);
  const name = ctx.now >= releaseAt ? releasedTitle : title;
  return (
    <WithShare blockId={block.id} name={name} image={config.thumbnail} ctx={ctx}>
      <PreSave
        blockId={block.id}
        title={title}
        releasedTitle={releasedTitle}
        artist={config.artist}
        releaseAt={releaseAt}
        releaseDay={releaseDay(config.releaseAt, config.releaseZone)}
        now={ctx.now}
        mode={ctx.mode}
        profileId={profileId}
        thumbnail={config.thumbnail}
        icon={config.icon}
        layout={config.layout}
        inCards={card}
        services={services}
        // A locked one's message comes with the unlock, not with the page.
        thankYou={config.lock && ctx.mode === "public" ? undefined : config.thankYou}
        lock={config.lock}
        email={emailAsk(config, ctx)}
        lockAge={config.lockAge}
        lockNote={config.lockNote}
        autoOpen={ctx.autoOpenId === block.id}
        newTab={ctx.openLinksInNewTab}
        share={sharedPlace(ctx, block.id, name)}
        // Never the postal address: it belongs in the release email only.
        notify={ctx.notifyIds?.has(block.id) ? { news: ctx.notify?.news ? consentText(ctx.displayName ?? "") : undefined } : undefined}
      />
    </WithShare>
  );
};

/** Always an <h2> (the profile name is the page's <h1>); `size` is visual only. */
const HeadingRenderer = ({ config }: BlockRendererProps<"heading">) => (
  <h2 className="pp-heading" data-size={config.size} style={config.align !== "inherit" ? { textAlign: config.align } : undefined}>
    {config.text}
  </h2>
);

const TextRenderer = ({ block, config, ctx }: BlockRendererProps<"text">) =>
  config.card ? (
    <WithShare blockId={block.id} name={config.title || "Text"} ctx={ctx}>
      <TextCard
        title={config.title}
        markdown={config.markdown}
        align={config.align !== "inherit" ? config.align : undefined}
        links={linkProps(ctx)}
        share={sharedPlace(ctx, block.id, config.title || ctx.displayName || "Text")}
        press={pressOf(ctx, block.id)}
        autoOpen={ctx.autoOpenId === block.id}
      />
    </WithShare>
  ) : (
    <div className="pp-text" style={config.align !== "inherit" ? { textAlign: config.align } : undefined}>
      <Markdown source={config.markdown} linkProps={linkProps(ctx)} />
    </div>
  );

const DividerRenderer = ({ config }: BlockRendererProps<"divider">) => <hr className="pp-divider" data-style={config.style} />;

/**
 * Social links: brand logos on badges drawn with the button
 * tokens, so their text has the button's validated contrast. Every
 * destination is rechecked here; an item that fails is left out, and its
 * `/go` index (the stored position) would answer 404 anyway.
 */
const SocialRenderer = ({ block, config, ctx }: BlockRendererProps<"social">) => {
  const style = config.style === "inherit" ? (ctx.socialStyle ?? "icon") : config.style;
  const tracked = ctx.mode === "public" && ctx.clickTrackingProfileId;
  const links = config.items.flatMap((item, index) => {
    const platform = getSocialPlatform(item.platform);
    const destination = socialDestination(item.platform, item.url);
    if (!platform || !destination || item.hidden) return [];
    const href = tracked ? socialClickPath(tracked, block.id, index) : destination.toString();
    // An icon's own color beats the page's choice; no color means the original black or white.
    const ink = socialInk(ctx.socialLook, item.color, socialBrandColor(item.platform));
    return [{ index, platform, href, ink }];
  });
  if (links.length === 0) return null;
  return (
    <ul className="pp-social" data-style={style} data-outline={ctx.socialLook?.outline || undefined} aria-label="Social links">
      {links.map(({ index, platform, href, ink }) => (
        <li key={index}>
          <a className="pp-social-link" href={href} aria-label={socialLinkName(platform)} style={ink ? ({ "--logo": ink } as CSSProperties) : undefined} {...linkProps(ctx)}>
            <span className="pp-social-mark" aria-hidden="true">
              <SocialMark platform={platform.id} plain={Boolean(ink)} />
            </span>
            {style === "pill" && (
              <span className="pp-social-label" aria-hidden="true">
                {platform.label}
              </span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
};

/** A button-styled action link; Email and Phone count each press through the beacon (they never navigate through `/go`). */
const ActionButton = ({ blockId, ctx, href, label, download, counted = false }: { blockId: string; ctx: RenderContext; href: string; label: string; download?: string; counted?: boolean }) => (
  <WithShare blockId={blockId} name={label} ctx={ctx}>
    <PressLink className="pp-btn" href={href} download={download} press={counted ? pressOf(ctx, blockId) : undefined}>
      <span className="pp-btn-label">
        <span className="pp-btn-title">{label}</span>
      </span>
    </PressLink>
  </WithShare>
);

const EmailRenderer = ({ block, config, ctx }: BlockRendererProps<"email">) => {
  const href = mailtoHref(config.email, config.subject);
  return href ? <ActionButton blockId={block.id} ctx={ctx} href={href} label={config.label} counted /> : null;
};

const PhoneRenderer = ({ block, config, ctx }: BlockRendererProps<"phone">) => {
  const href = telHref(config.phone);
  return href ? <ActionButton blockId={block.id} ctx={ctx} href={href} label={config.label} counted /> : null;
};

/**
 * Contact card: the public page downloads the published card
 * from `/api/vcard`; the preview downloads the draft's card as a `data:` URL.
 * The server counts the public one when it sends the card; the preview's is never counted.
 */
const ContactRenderer = ({ block, config, ctx }: BlockRendererProps<"contact">) => {
  const href =
    ctx.mode === "public" && ctx.clickTrackingProfileId ? vcardPath(ctx.clickTrackingProfileId, block.id) : vcardDataUrl(config);
  if (!href) return null;
  return (
    <WithShare blockId={block.id} name={config.label} ctx={ctx}>
      <ContactCard
        label={config.label}
        contact={{ firstName: config.firstName, lastName: config.lastName, organization: config.organization, jobTitle: config.jobTitle, email: config.email, phone: config.phone, website: config.website, note: config.note }}
        href={href} fileName={vcardFileNames(config).ascii} share={sharedPlace(ctx, block.id, config.label)} autoOpen={ctx.autoOpenId === block.id} />
    </WithShare>
  );
};

/**
 * Uploaded image: an `<img>` with the server-stamped size, so
 * its box is reserved before it decodes; same-origin only, so no CSP change
 * and no image optimizer. A decorative image has empty alt text and never a
 * link; a linked image's alt text names the link.
 */
const ImageRenderer = ({ block, config, ctx }: BlockRendererProps<"image">) => {
  if (!isMediaUrl(config.src)) return null;
  const href = config.href && !config.decorative ? linkBlockHref(block, config.href, ctx) : undefined;
  return <ImageFigure src={config.src} alt={config.decorative ? "" : config.alt} width={config.width} height={config.height} caption={config.caption} aspect={config.aspect} href={href} links={linkProps(ctx)} />;
};

/**
 * Video and music: the player's details are rebuilt from the
 * canonical URL through the parser on every render, so the raw stored string
 * never reaches an attribute. The cover is the owner's own picture, or the copy the
 * server took of the provider's when the address was saved: never a provider's address.
 * The provider link sits outside the player: it works without JavaScript, isn't
 * counted, and stays as the way out when a player fails.
 */
function Embed({ embed: parsed, playerId, title, cover, ctx, blockId, ...song }: { embed: EmbedInfo | null; playerId?: string; title?: string; cover?: string; ctx: RenderContext; blockId: string; size?: SongSize | "tile"; line?: string; isNew?: boolean; showTitle?: boolean }) {
  if (!parsed) return null;
  // Bandcamp and Rumble need an id the server read from the provider; without it the card is a plain link to the provider.
  const embed = withPlayerId(parsed, playerId);
  const name = title ?? embed.defaultTitle;
  const image = isMediaUrl(cover) ? cover : undefined;
  return (
    <WithShare blockId={blockId} name={name} image={image} ctx={ctx}>
      <EmbedPlayer
        embed={embed}
        box={embed.box}
        kind={embed.kind}
        label={embed.label}
        name={name}
        openUrl={embed.canonicalUrl}
        cover={image}
        loadable={ctx.mode === "public" && Boolean(embed.frameSrc)}
        linkOnly={!embed.frameSrc}
        press={pressOf(ctx, blockId)}
        share={sharedPlace(ctx, blockId, name)}
        {...song}
      />
    </WithShare>
  );
}

const VideoRenderer = ({ block, config, ctx }: BlockRendererProps<"video">) => <Embed embed={parseEmbed(config.url, "video")} playerId={config.playerId} title={config.title} cover={shownCover(config)} ctx={ctx} blockId={block.id} showTitle={config.showTitle} />;
/** A song alone uses its own size (expanded when none was saved); in a collection the collection decides (`songSize`). */
const MusicRenderer = ({ block, config, ctx, songSize }: BlockRendererProps<"music"> & { songSize?: SongSize | "tile" }) => (
  <Embed embed={parseEmbed(config.url, "music")} playerId={config.playerId} title={config.title} cover={shownCover(config)} ctx={ctx} blockId={block.id} size={songSize ?? config.layout ?? "expanded"} line={config.line} isNew={config.isNew} showTitle={config.showTitle} />
);

/** Fixed sizes only (`data-size` → globals.css); never focusable or announced. */
const SpacerRenderer = ({ config }: BlockRendererProps<"spacer">) => <div className="pp-spacer" data-size={config.size} aria-hidden="true" />;

const SubscribeRenderer = ({ block, config, ctx }: BlockRendererProps<"subscribe">) => (
  <SubscribeForm
    profileId={ctx.mode === "public" ? ctx.clickTrackingProfileId : undefined}
    blockId={block.id}
    title={config.title}
    description={config.description}
    buttonLabel={config.buttonLabel}
    consent={consentText(ctx.displayName ?? "this profile")}
    inert={ctx.mode !== "public"}
  />
);

const MessageRenderer = ({ block, config, ctx }: BlockRendererProps<"message">) => (
  <WithShare blockId={block.id} name={config.title} ctx={ctx}>
    {ctx.message && <MessageButton place={ctx.message} blockId={block.id} label={config.title} className="pp-btn" />}
  </WithShare>
);

/** A product on Home: the shop's card, in the layout of the collection it sits in (a plain list outside one). */
const ProductRenderer = ({ block, ctx, layout = "list" }: BlockRendererProps<"product"> & { layout?: BlockConfig<"collection">["layout"] }) => (
  <ProductItem
    product={withoutOptions(block)}
    env={{ mode: ctx.mode, profileId: ctx.clickTrackingProfileId, pageUrl: ctx.share?.pageUrl, newTab: ctx.openLinksInNewTab }}
    layout={layout}
    eager={false}
    autoOpen={ctx.autoOpenId === block.id}
  />
);

/** A collection's title, links and songs. `ProfileBlocks` passes them; an empty collection isn't shown to visitors. */
const CollectionRenderer = ({ block, config, ctx, links = [] }: BlockRendererProps<"collection"> & { links?: readonly Block[] }) => {
  if (links.length === 0) return null;
  const songs = links.some((l) => l.type === "music") || undefined;
  const songSize = config.layout === "list" ? (config.size ?? "compact") : config.layout === "carousel" ? "expanded" : "tile";
  const items = links.map((link) => (
    <li key={link.id} className="pp-block" id={`profile-block-${link.id}`} data-block-id={link.id} data-block-type={link.type}>
      <RenderBlock block={link} ctx={ctx} card={config.layout !== "list"} layout={config.layout} songSize={songSize} />
    </li>
  ));
  return (
    <section className="pp-collection" data-songs={songs} aria-labelledby={config.title ? `collection-${block.id}` : undefined}>
      {config.title && (
        <h2 className="pp-heading" id={`collection-${block.id}`}>
          {config.title}
        </h2>
      )}
      {config.layout === "carousel" ? (
        <Carousel label={config.title} noun={songs ? "items" : "links"}>
          {items}
        </Carousel>
      ) : (
        <ul className="pp-cards" data-layout={config.layout}>
          {items}
        </ul>
      )}
    </section>
  );
};

type RendererMap = { [K in RenderableBlockType]: ComponentType<BlockRendererProps<K>> };

export const BLOCK_RENDERERS: RendererMap = {
  link: LinkRenderer,
  heading: HeadingRenderer,
  text: TextRenderer,
  divider: DividerRenderer,
  social: SocialRenderer,
  email: EmailRenderer,
  phone: PhoneRenderer,
  contact: ContactRenderer,
  spacer: SpacerRenderer,
  image: ImageRenderer,
  video: VideoRenderer,
  music: MusicRenderer,
  subscribe: SubscribeRenderer,
  message: MessageRenderer,
  collection: CollectionRenderer,
  product: ProductRenderer,
  presave: PreSaveRenderer,
};

type Extras = { card?: boolean; links?: readonly Block[]; layout?: BlockConfig<"collection">["layout"]; songSize?: SongSize | "tile" };

/**
 * A locked video, song, picture, text card or contact card: its face only. Its own renderer is never called and
 * nothing but the title, the lock, the age and the owner's note is handed to the browser, so the content can't be
 * in the page.
 */
function Locked({ block, ctx, card = false, songSize }: { block: Extract<Block, { type: LockedKind }>; ctx: RenderContext } & Extras) {
  if (block.type === "image" && !isMediaUrl(block.config.src)) return null;
  const { lock, lockAge, lockNote } = block.config;
  return (
    <LockedItem
      kind={block.type}
      profileId={ctx.mode === "public" ? ctx.clickTrackingProfileId : undefined}
      blockId={block.id}
      title={lockedTitle(block)}
      lock={lock!}
      email={emailAsk(block.config, ctx)}
      age={lockAge}
      note={lockNote}
      card={card}
      songSize={songSize}
      newTab={ctx.openLinksInNewTab}
      links={linkProps(ctx)}
      // A picture has no share menu, locked or not.
      share={block.type === "image" ? undefined : sharedPlace(ctx, block.id, faceName(block))}
      press={pressOf(ctx, block.id)}
    />
  );
}

/** Every block is drawn here: with the title this visitor gets, and moving if it is animated and can be. */
function RenderBlock({ block: stored, ctx, ...rest }: { block: Block; ctx: RenderContext } & Extras) {
  if (!isRenderableBlockType(stored.type)) return null;
  const block = personalize(stored, ctx.visitor);
  const Renderer = BLOCK_RENDERERS[block.type as RenderableBlockType] as ComponentType<BlockRendererProps<RenderableBlockType>>;
  // A link and a pre-save draw their own locked face; every other locked type never reaches its renderer.
  const drawn = lockOf(block) && isLockedKind(block.type) ? <Locked block={block as Extract<Block, { type: LockedKind }>} ctx={ctx} {...rest} /> : <Renderer block={block as never} config={block.config as never} ctx={ctx} {...rest} />;
  const { animation } = block.config as { animation?: string };
  const motion = powerUpsOf(block.type, block.config).animations.find((a) => a === animation);
  return motion ? (
    <div className="pp-motion-link" data-motion={motion}>
      {drawn}
    </div>
  ) : (
    drawn
  );
}

/** Whether the block is set to open its pop-up on arrival and can. A locked one never does. */
function opensOnArrival(block: Block) {
  const { priority, lock } = block.config as { priority?: string; lock?: string };
  return priority === "expand" && !lock && powerUpsOf(block.type, block.config).priority === "expand";
}

/**
 * The blocks this visitor gets, in stored order: on the page now and not
 * hidden from them by a rule (`shownTo`).
 */
export function blocksFor(blocks: readonly Block[], ctx: Pick<RenderContext, "now" | "visitor" | "subscribeLive"> & { message?: unknown }): Block[] {
  return blocks.filter((b) => {
    if (b.type === "product" && !productOnPage(b, blocks, ctx.now)) return false;
    if (!shownTo(b, blocks, ctx.visitor, ctx.now)) return false;
    // A block locked by email is on the page only while sign-ups work, like a Subscribe block.
    if (b.type === "subscribe" || lockOf(b) === "email") return Boolean(ctx.subscribeLive);
    return b.type !== "message" || Boolean(ctx.message);
  });
}

const collectionOf = (b: Block) => (b.type === "link" || b.type === "product" || b.type === "presave" || b.type === "music" ? b.config.collection : undefined);

/**
 * `part` splits off a leading social row: with a shop, the page draws it above the Home | Shop switch
 * (`"lead"`) and the rest below it (`"rest"`).
 */
export function ProfileBlocks({ blocks, ctx, part = "all" }: { blocks: readonly Block[]; ctx: RenderContext; part?: "all" | "lead" | "rest" }) {
  const shown = blocksFor(blocks, ctx);
  const collections = new Set(shown.filter((b) => b.type === "collection").map((b) => b.id));
  const inCollection = (b: Block) => collections.has(collectionOf(b) ?? "");
  const top = shown.filter((b) => !inCollection(b) && (b.type !== "collection" || shown.some((l) => collectionOf(l) === b.id)));
  const lead = top[0]?.type === "social" ? 1 : 0;
  const drawn = part === "lead" ? top.slice(0, lead) : part === "rest" ? top.slice(lead) : top;
  if (drawn.length === 0) return null;
  // One pop-up at most: the first in page order, a collection's blocks in its place.
  const inOrder = top.flatMap((b) => (b.type === "collection" ? shown.filter((l) => collectionOf(l) === b.id) : [b]));
  const notifyIds = ctx.notify && new Set(shown.flatMap((b) => (b.type === "presave" && takesSignups(b, blocks, ctx.now) ? [b.id] : [])));
  const drawnCtx = { ...ctx, notifyIds, ...(ctx.mode === "public" && { autoOpenId: inOrder.find(opensOnArrival)?.id }) };
  return (
    <div className="pp-blocks">
      {drawn.map((block) => (
        <div key={block.id} className="pp-block" id={`profile-block-${block.id}`} data-block-id={block.id} data-block-type={block.type}>
          <RenderBlock block={block} ctx={drawnCtx} {...(block.type === "collection" ? { links: shown.filter((l) => collectionOf(l) === block.id) } : {})} />
        </div>
      ))}
    </div>
  );
}
