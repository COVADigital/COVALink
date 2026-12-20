import type { ComponentProps } from "react";
import { stillUrl } from "@/features/media/layout.mjs";
import { isMediaUrl } from "@/lib/validation/media";

/**
 * An image on a profile page. An uploaded one may be an animation, so visitors
 * who ask for reduced motion get its still first frame, and the editor preview
 * always shows that. Anything else is a plain `<img>`.
 */
export function Picture({ className, src, alt, mode, ...img }: Omit<ComponentProps<"img">, "src" | "alt"> & { src: string; alt: string; mode: "public" | "preview" }) {
  if (mode === "preview" || !isMediaUrl(src)) {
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
