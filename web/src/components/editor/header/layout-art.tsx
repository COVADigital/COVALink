import { SHAPE_PATHS } from "@/features/themes/header";
import type { HeaderLayout, HeaderShape } from "@/features/themes/schema";

const person = "fill-cl-accent";
const back = "fill-cl-accent/25";

/** Head and shoulders, standing on the bottom edge of a square. */
const Person = ({ x = 0, y = 0, size = 40 }: { x?: number; y?: number; size?: number }) => (
  <svg x={x} y={y} width={size} height={size} viewBox="0 0 40 40" className={person}>
    <circle cx="20" cy="14" r="8" />
    <path d="M4 40C4 29 11 25 20 25s16 4 16 15z" />
  </svg>
);

/** A portrait cut to a circle. */
const Portrait = ({ cx, cy, r }: { cx: number; cy: number; r: number }) => (
  <svg x={cx - r} y={cy - r} width={2 * r} height={2 * r} viewBox="0 0 38 38">
    <circle cx="19" cy="19" r="19" className="fill-cl-surface" />
    <circle cx="19" cy="19" r="19" className={back} />
    <circle cx="19" cy="15" r="6.5" className={person} />
    <path d="M6.2 33C7 27 11 24 19 24s12 3 12.8 9A19 19 0 0 1 6.2 33z" className={person} />
  </svg>
);

/** A small drawing of a header layout, for its card. */
export function LayoutArt({ layout }: { layout: HeaderLayout }) {
  return (
    <svg viewBox="0 0 64 52" className="mx-auto w-full max-w-16" aria-hidden="true">
      {layout === "classic" && <Portrait cx={32} cy={27} r={18} />}
      {layout === "hero" && (
        <>
          <rect x="4" y="3" width="56" height="46" rx="7" className={back} />
          <Person x={12} y={2} size={40} />
          <path d="M4 38h56v4a7 7 0 0 1-7 7H11a7 7 0 0 1-7-7z" className="fill-cl-surface/85" />
          <path d="M19 44h26" className="stroke-cl-ink" strokeWidth="3.5" strokeLinecap="round" />
        </>
      )}
      {layout === "banner" && (
        <>
          <path d="M11 4h42a7 7 0 0 1 7 7v17H4V11a7 7 0 0 1 7-7z" className={back} />
          <circle cx="32" cy="30" r="17" className="fill-cl-surface" />
          <Portrait cx={32} cy={30} r={15} />
        </>
      )}
      {layout === "cutout" && (
        <>
          <path d="M8 9h48M13 18h38" className="stroke-cl-accent/35" strokeWidth="5" strokeLinecap="round" />
          <Person x={12} y={9} size={40} />
        </>
      )}
      {layout === "shape" && (
        <>
          <svg x="4" y="5" width="56" height="42" viewBox="0 0 100 75" preserveAspectRatio="none" className={back}>
            <path d={SHAPE_PATHS.flower} />
          </svg>
          <Person x={18} y={13} size={28} />
        </>
      )}
    </svg>
  );
}

export function ShapeArt({ shape }: { shape: HeaderShape }) {
  return (
    <svg viewBox="0 0 100 75" className="mx-auto mt-2 mb-0.5 h-4.5 fill-current" aria-hidden="true">
      <path d={SHAPE_PATHS[shape]} />
    </svg>
  );
}
