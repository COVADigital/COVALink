import { BadgeCheck, ImageIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Visitor } from "@/features/blocks/visibility";
import type { Block } from "@/features/blocks/block";
import { ProfileBlocks, type RenderContext, type SharePlace, type ViewBlock } from "@/components/profile/blocks";
import { stillUrl } from "@/features/media/layout.mjs";
import type { ProfileDocument } from "@/features/profiles/document";
import { followersText, type Followers } from "@/features/profiles/followers";
import { contrastRatio } from "@/features/themes/contrast";
import { themeToStyle } from "@/features/themes/css";
import { headerOf, shownLayout, type ThemeHeader } from "@/features/themes/header";
import { isShopOpen, shopProducts } from "@/features/shop/products";
import { isMediaUrl } from "@/lib/validation/media";
import type { MessageIntro } from "@/features/messaging/settings";
import { Picture } from "./picture";
import { ShopCard, ShopPill, ShopProducts, type ProfileViewName } from "./shop";
import type { FooterData } from "@/features/legal/footer";
import { FooterLinks } from "./footer-links";
import { previewFooter, type PreviewSite } from "./footer-preview";
import { TopBar } from "./top-bar";
import { ViewOnMobile } from "./view-on-mobile";
import "./theme-fonts";

export type { ProfileViewName };

type HeaderContent = ProfileDocument["header"];

/** A profile document whose blocks may include incomplete editor blocks (preview only). */
export type ViewDocument = Omit<ProfileDocument, "blocks"> & { blocks: readonly ViewBlock[] };

/**
 * Profile header shared by the public page and the editor preview (one
 * rendering path). Pure and client-safe: no server-only imports.
 * External avatars are loaded with `no-referrer` so the visitor's current URL
 * isn't sent to the image host (their IP and user agent still are).
 */
export function ProfileHeader({
  header,
  look,
  followers,
  verified,
  mode,
}: {
  header: HeaderContent;
  look: ThemeHeader;
  followers?: Followers;
  verified: boolean;
  mode: "public" | "preview";
}) {
  const NameTag = mode === "public" ? "h1" : "p";
  const banner = isMediaUrl(look.bannerUrl) ? look.bannerUrl : undefined;
  const logo = isMediaUrl(look.logoUrl) ? look.logoUrl : undefined;
  const layout = shownLayout(look.layout, Boolean(header.avatarUrl));
  return (
    // A banner that is still to be chosen has a placeholder in the editor; visitors see the classic header.
    <header className="pp-header" data-layout={layout === "banner" && !banner && mode === "public" ? "classic" : layout}>
      {layout === "banner" &&
        (banner ? (
          <Picture className="pp-banner" src={banner} mode={mode} alt="" decoding="async" />
        ) : (
          mode === "preview" && (
            <span className="pp-banner pp-banner-empty" data-testid="banner-placeholder">
              <ImageIcon aria-hidden="true" />
            </span>
          )
        ))}
      {header.avatarUrl && (
        <Picture
          className="pp-avatar"
          src={header.avatarUrl}
          mode={mode}
          alt=""
          width={96}
          height={96}
          referrerPolicy="no-referrer"
          decoding="async"
        />
      )}
      <NameTag className="pp-name" data-testid="profile-name">
        {logo ? <Picture className="pp-logo" src={logo} mode={mode} alt={header.displayName} decoding="async" /> : header.displayName}
        {verified && (
          <BadgeCheck className="pp-verified" role="img" aria-label="Verified" />
        )}
      </NameTag>
      {header.bio && (
        <p className="pp-bio" data-testid="profile-bio">
          {header.bio}
        </p>
      )}
      {followers && (
        <p className="pp-followers" data-testid="profile-followers">
          {followersText(followers)}
        </p>
      )}
    </header>
  );
}

/**
 * Themed profile page body, shared by `/{handle}` and the editor preview: the
 * header, then the ordered blocks (`ProfileBlocks` renders only visible blocks
 * of reviewed types). `mode="preview"` renders the same markup inside
 * the editor (no page-level <main>, name not an <h1>, links open a new tab,
 * incomplete editor blocks shown as placeholders).
 */
export function ProfileView({
  document,
  verified,
  mode,
  clickTrackingProfileId,
  subscribeLive,
  messages,
  share,
  visitor,
  now,
  intro,
  view = "home",
  onView,
  handle,
  footer,
  site,
}: {
  document: ViewDocument;
  verified: boolean;
  mode: "public" | "preview";
  /** Public page only: routes link blocks through `/go` (RenderContext). */
  clickTrackingProfileId?: string;
  /** Public page only: whether Subscribe blocks and the Subscribe button are shown (RenderContext). */
  subscribeLive?: boolean;
  /** The owner's message settings. Public page: only while messages can be sent. Preview: whenever they are on. */
  messages?: MessageIntro;
  /** The live page's address: shows the buttons at the top and the share menus on links. */
  share?: SharePlace;
  /** Who is looking and when, for rules and schedules (RenderContext). */
  visitor?: Visitor;
  now: number;
  /** Public page only: shown under the header, inside the theme (the business card's welcome panel). */
  intro?: ReactNode;
  /** Which part is shown: the blocks (`home`) or the shop's products (`shop`). The header stays in both. */
  view?: ProfileViewName;
  /** Preview only: called by the Home | Shop switch, which is made of buttons there. */
  onView?: (view: ProfileViewName) => void;
  /** Public page only: the profile's handle, so the Home | Shop switch and the Shop card are links. */
  handle?: string;
  /** Public page: the footer row's data. */
  footer?: FooterData;
  /** Preview: the stored site facts for the footer row, so it matches the live page. Without it, a preview draws no footer row. */
  site?: PreviewSite;
}) {
  const Root = mode === "public" ? "main" : "div";
  // A blur background draws the avatar, only when it is an uploaded image (an external address never reaches CSS).
  const blurImage = document.theme.background.type === "blur" && isMediaUrl(document.header.avatarUrl) ? document.header.avatarUrl : undefined;
  // Beside a plain or gradient column, wide pages show the header's large picture blurred.
  const look = headerOf(document.theme);
  const large = look.layout === "hero" ? document.header.avatarUrl : look.layout === "banner" ? look.bannerUrl : undefined;
  const photo = ["solid", "gradient"].includes(document.theme.background.type) && isMediaUrl(large) ? large : undefined;
  const animate = document.theme.background.type === "gradient" && document.theme.background.animate;
  const { avatarUrl, displayName } = document.header;
  const ink = document.theme.text.color;
  const image = avatarUrl && stillUrl(avatarUrl);
  // Products: the unfinished ones of the editor have no photos or address yet, so they wait out of sight.
  const complete = document.blocks.filter((b): b is Block => !("incomplete" in b));
  const products = shopProducts({ blocks: complete }, now);
  const shop = document.settings.shop;
  const shopOpen = isShopOpen({ blocks: complete, settings: document.settings }, now);
  const link = mode === "public" ? handle : undefined;
  const env = { mode, profileId: clickTrackingProfileId, pageUrl: share?.pageUrl, newTab: document.settings.openLinksInNewTab };
  const message = messages && share && { profileId: share.profileId, name: displayName, image, intro: messages, inert: mode === "preview" };
  const ctx: RenderContext = {
    mode,
    share,
    openLinksInNewTab: document.settings.openLinksInNewTab,
    clickTrackingProfileId,
    socialStyle: document.theme.social.style,
    socialLook: document.theme.social,
    displayName: document.header.displayName,
    subscribeLive,
    message,
    visitor,
    now,
  };
  return (
    <>
    <div className="pp-root" data-mode={mode} data-blur={blurImage ? "" : undefined}
      data-animate={animate ? "" : undefined} data-photo={photo ? "" : undefined} style={themeToStyle(document.theme, { blurImage, photo })}>
      <Root className="pp-container">
        {share && (
          <TopBar
            page={{ name: displayName, url: share.pageUrl, pageUrl: share.pageUrl, image, preview: mode === "preview" }}
            message={messages?.button ? message : undefined}
            subscribe={document.settings.subscribeButton && (mode === "preview" || Boolean(subscribeLive))}
            profileId={share.profileId}
            dark={contrastRatio(ink, "#000000") > contrastRatio(ink, "#ffffff")}
          />
        )}
        <ProfileHeader header={document.header} look={look} followers={document.settings.followers} verified={verified} mode={mode} />
        {/* A social row that starts the page sits above the switch, as it does on the Home page without a shop. */}
        {shopOpen && <ProfileBlocks blocks={document.blocks} ctx={ctx} part="lead" />}
        {shopOpen && <ShopPill view={view} handle={link} onView={onView} />}
        {view === "shop" ? (
          <ShopProducts products={products} layout={shop.layout} env={env} />
        ) : (
          <>
            {intro}
            <ProfileBlocks blocks={document.blocks} ctx={ctx} part={shopOpen ? "rest" : "all"} />
            {shopOpen && shop.onHome && <ShopCard products={products} env={env} handle={link} onView={onView} />}
          </>
        )}
        {(footer || (mode === "preview" && site)) && (
          <FooterLinks
            data={footer ?? previewFooter(document, shopOpen, now, site)}
            profileId={share?.profileId ?? ""}
            image={image || undefined}
            inert={mode === "preview"}
          />
        )}
        {document.settings.showBranding && (
          <footer className="pp-footer">
            <span>Made with COVALink</span>
          </footer>
        )}
        {animate && (
          // Lets visitors stop the moving background (CSS shows it only when the background moves).
          <label className="pp-motion">
            <input type="checkbox" className="pp-motion-input" />
            Pause background animation
          </label>
        )}
      </Root>
    </div>
    {mode === "public" && share && <ViewOnMobile url={share.pageUrl} />}
    </>
  );
}
