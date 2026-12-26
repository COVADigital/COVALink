import type { ComponentProps } from "react";
import { stillUrl } from "@/features/media/layout.mjs";
import type { MarkdownLinkProps } from "@/lib/markdown";
import { isMediaUrl } from "@/lib/validation/media";

/** An image block's picture, its link if it has one, and its caption. */
export function ImageFigure({ src, alt, width, height, caption, aspect, href, links }: { src: string; alt: string; width: number; height: number; caption?: string; aspect: string; href?: string; links: MarkdownLinkProps }) {
  const image = <Picture className="pp-image" src={src} alt={alt} width={width} height={height} loading="lazy" decoding="async" />;
  return (
    <figure className="pp-figure" data-aspect={aspect}>
      {href ? (
        <a className="pp-image-link" href={href} {...links}>
          {image}
        </a>
      ) : (
        image
      )}
      {caption && <figcaption className="pp-caption">{caption}</figcaption>}
    </figure>
  );
}

/**
 * An image on a profile page. An uploaded one may be an animation, so visitors
 * who ask for reduced motion get its still first frame. Anything else is a plain
 * `<img>`.
 */
export function Picture({ className, src, alt, ...img }: Omit<ComponentProps<"img">, "src" | "alt"> & { src: string; alt: string }) {
  if (!isMediaUrl(src)) {
    // eslint-disable-next-line @next/next/no-img-element -- uploaded media is already resized; an external image's size is unknown
    return <img className={className} src={stillUrl(src)} alt={alt} {...img} />;
  }
  return (
    <picture className="pp-picture">
      <source media="(prefers-reduced-motion: reduce)" srcSet={stillUrl(src)} />
      <img className={className} src={src} alt={alt} {...img} />
    </picture>
  );
}
