"use client";

import { useEffect, useRef, useState } from "react";
import { parseEmbed, withPlayerId } from "@/features/blocks/embeds";
import type { LinkLock } from "@/features/blocks/link-options";
import { LOCKED_NAMES, type LockedKind } from "@/features/blocks/title";
import type { SongSize } from "@/features/blocks/definitions";
import type { UnlockedContact, UnlockedImage, UnlockedPlayer, UnlockedText } from "@/features/links/content";
import type { MarkdownLinkProps } from "@/lib/markdown";
import { isMediaUrl } from "@/lib/validation/media";
import { EmbedPlayer } from "./embed-player";
import { LINK_ICON_COMPONENTS } from "./link-icons";
import { LockedLink, PASS_MARGIN } from "./locked-link";
import { ShareMenu, type Shared } from "./page-share";
import { ImageFigure } from "./picture";
import type { Press } from "./press";
import { ContactCard, TextCard } from "./sheet-blocks";

const KINDS: Record<LockedKind, { noun: string; icon: keyof typeof LINK_ICON_COMPONENTS }> = {
  video: { noun: "video", icon: "video" },
  music: { noun: "song", icon: "music" },
  image: { noun: "picture", icon: "image" },
  text: { noun: "text", icon: "book" },
  contact: { noun: "contact card", icon: "users" },
};

interface Props {
  kind: LockedKind;
  /** Public page only. */
  profileId?: string;
  blockId: string;
  /** The title the server drew for this visitor, if the owner gave one. It stays after unlocking. */
  title?: string;
  lock: LinkLock;
  age?: string;
  note?: string;
  /** In a grid, carousel or showcase collection. */
  card: boolean;
  /** How the collection draws its songs. */
  songSize?: SongSize | "tile";
  newTab: boolean;
  links: MarkdownLinkProps;
  /** Its share menu and pop-up share button: its place on the page, without a picture. */
  share?: Shared;
  press?: Press;
}

/**
 * A locked block that is not a link or a pre-save: a button with its title, and after the right answer the content
 * the server sends back (features/links/content.ts). An unlock lasts for this page view or until its pass runs out,
 * then the next press asks again. A player still waits for its own play button, so nothing contacts a provider on
 * unlock.
 */
export function LockedItem(props: Props) {
  const { kind, profileId, blockId, title, share } = props;
  const [unlocked, setUnlocked] = useState<{ content: unknown; until: number } | null>(null);
  const [again, setAgain] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const Icon = LINK_ICON_COMPONENTS[KINDS[kind].icon];
  const name = title ?? LOCKED_NAMES[kind];

  useEffect(() => {
    // The unlock button is gone, so focus moves to what took its place; a pop-up that opened has taken it already.
    if (unlocked) {
      if (!root.current?.querySelector("dialog")) (root.current?.querySelector<HTMLElement>("button, a[href]") ?? root.current)?.focus();
    } else if (again) {
      // Focused first, so closing the dialog returns here and not to the page body.
      trigger.current?.focus();
      trigger.current?.click();
    }
  }, [unlocked, again]);

  return (
    <div
      ref={root}
      className={share ? "pp-link" : undefined}
      tabIndex={-1}
      onClickCapture={(e) => {
        if (!unlocked || Date.now() < unlocked.until) return;
        const el = (e.target as Element).closest("a, button");
        // Closing a pop-up and the share menu still work; anything that shows the content, or needs the pass, asks again.
        if (!el || el.matches(".pp-link-share") || (el.closest("dialog") && !el.matches('a[href*="?k="]'))) return;
        e.preventDefault();
        e.stopPropagation();
        setUnlocked(null);
        setAgain(true);
      }}
    >
      {unlocked ? (
        <Content {...props} content={unlocked.content} />
      ) : (
        <LockedLink
          ref={trigger}
          noun={KINDS[kind].noun}
          profileId={profileId}
          blockId={blockId}
          title={name}
          lock={props.lock}
          age={props.age}
          note={props.note}
          className={props.card ? "pp-btn pp-card" : "pp-btn"}
          newTab={props.newTab}
          onUnlock={(body) => {
            const { expiresIn, ...content } = body as { expiresIn: number };
            setAgain(false);
            setUnlocked({ content, until: Date.now() + expiresIn * 1000 - PASS_MARGIN });
          }}
        >
          {props.card && (
            <span className="pp-thumb pp-thumb-icon" aria-hidden="true">
              <Icon />
            </span>
          )}
          <span className="pp-btn-label">
            <span className="pp-btn-title">{name}</span>
          </span>
        </LockedLink>
      )}
      {share && <ShareMenu item={share} press={props.press} />}
    </div>
  );
}

function Content({ kind, title, content, songSize, links, share, press }: Props & { content: unknown }) {
  switch (kind) {
    case "video":
    case "music": {
      const c = content as UnlockedPlayer;
      const parsed = parseEmbed(c.url, kind);
      if (!parsed) return null;
      const embed = withPlayerId(parsed, c.playerId);
      return (
        <EmbedPlayer
          embed={embed}
          box={embed.box}
          kind={embed.kind}
          label={embed.label}
          name={title ?? c.title ?? embed.defaultTitle}
          openUrl={embed.canonicalUrl}
          cover={isMediaUrl(c.cover) ? c.cover : undefined}
          loadable={Boolean(embed.frameSrc)}
          linkOnly={!embed.frameSrc}
          press={press}
          share={share}
          size={songSize ?? c.size ?? "expanded"}
          line={c.line}
          isNew={c.isNew}
          showTitle={c.showTitle}
        />
      );
    }
    case "image":
      return <ImageFigure {...(content as UnlockedImage)} links={links} />;
    case "text": {
      const c = content as UnlockedText;
      // Unlocking was the visit and was counted, so opening it isn't counted again.
      return <TextCard title={title ?? c.title} markdown={c.markdown} align={c.align === "inherit" ? undefined : c.align} links={links} share={share} autoOpen />;
    }
    case "contact": {
      const { label, href, fileName, ...contact } = content as UnlockedContact;
      return <ContactCard label={title ?? label} contact={contact} href={href} fileName={fileName} share={share} autoOpen />;
    }
  }
}
