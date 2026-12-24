import type { ReactNode } from "react";
import type { ToolId } from "@/features/audience/tools";

/** Decorative drawings, all 211 x 151. Their colours are fixed, so they look the same in light and dark mode. */
const INK = "#10262e";
const PALE = "#dfe7e8";
const round = { strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;

/** A grey bar standing for a line of text. */
const Line = ({ x, y, w, h = 5, fill = PALE }: { x: number; y: number; w: number; h?: number; fill?: string }) => <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} />;
const Person = ({ x, y, r, fill }: { x: number; y: number; r: number; fill: string }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 20})`}>
    <circle r="20" fill={fill} />
    <circle cy="-5" r="6.5" fill="#fff" />
    <path d="M-12 14a12 11 0 0 1 24 0 20 20 0 0 1-24 0Z" fill="#fff" />
  </g>
);
/** A made-up pattern that looks like a QR code; it can't be scanned. */
const Code = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <rect width="42" height="42" rx="6" fill="#fff" />
    <path d="M7 7h10v10H7zM25 7h10v10H25zM7 25h10v10H7z" stroke={INK} strokeWidth="3" fill="none" />
    <path d="M24 24h5v5h-5zM31 24h5v4h-5zM24 32h4v4h-4zM31 31h5v5h-5zM20 7h2v6h-2zM20 17h3v4h-3z" fill={INK} />
  </g>
);

const ART: Record<ToolId, { back: string; art: ReactNode }> = {
  subscribe: {
    back: "#a8e2df",
    art: (
      <>
        <rect x="46" y="30" width="112" height="140" rx="12" fill="#fff" />
        <Person x={102} y={62} r={19} fill="#008c8d" />
        <Line x={72} y={91} w={60} h={6} fill={INK} />
        <rect x="58" y="108" width="88" height="22" rx="7" fill="#eef3f3" />
        <Line x={66} y={116.5} w={42} fill="#a9b8bb" />
        <rect x="136" y="62" width="50" height="58" rx="11" fill={INK} />
        <g stroke="#fff" strokeWidth="2.2" {...round}>
          <rect x="150" y="74" width="22" height="16" rx="3" />
          <path d="m151 77 10 7 10-7" />
        </g>
        <Line x={149} y={102} w={24} fill="#fff" />
        <circle cx="46" cy="58" r="17" fill="#c6f135" />
        <path d="M46 50v16M38 58h16" stroke={INK} strokeWidth="3" {...round} />
      </>
    ),
  },
  messages: {
    back: "#5e45cd",
    art: (
      <>
        <path d="M42 30h92a14 14 0 0 1 14 14v18a14 14 0 0 1-14 14H56L38 90l4-14a14 14 0 0 1-14-14V44a14 14 0 0 1 14-14Z" fill="#fff" />
        <Line x={44} y={44} w={82} h={6} />
        <Line x={44} y={57} w={54} h={6} />
        <path d="M91 88h78a14 14 0 0 1 14 14v14a14 14 0 0 1-14 14l4 13-17-13H91a14 14 0 0 1-14-14v-14a14 14 0 0 1 14-14Z" fill="#c6f135" />
        <Line x={94} y={102} w={70} h={6} fill={INK} />
        <Line x={94} y={114} w={40} h={6} fill={INK} />
        <circle cx="152" cy="34" r="12" fill="#e65909" />
      </>
    ),
  },
  card: {
    back: "#e65909",
    art: (
      <>
        <rect x="87" y="28" width="78" height="104" rx="11" fill="#00565a" transform="rotate(10 126 80)" />
        <rect x="52" y="24" width="82" height="108" rx="11" fill={INK} transform="rotate(-6 93 78)" />
        <g transform="rotate(-6 93 78)">
          <Line x={64} y={38} w={46} h={7} fill="#fff" />
          <Line x={64} y={51} w={30} fill="#7d9299" />
          <Code x={72} y={78} />
        </g>
      </>
    ),
  },
  lock: {
    back: "#00565a",
    art: (
      <>
        <rect x="26" y="26" width="159" height="28" rx="14" fill="#fff" opacity="0.28" />
        <rect x="26" y="62" width="159" height="34" rx="17" fill="#fff" />
        <circle cx="45" cy="79" r="9" fill="#58c5c2" />
        <Line x={62} y={76} w={58} h={6} fill={INK} />
        <rect x="26" y="104" width="159" height="28" rx="14" fill="#fff" opacity="0.28" />
        <circle cx="156" cy="79" r="25" fill="#f2b632" />
        <path d="M149 77v-6a7 7 0 0 1 14 0v6" stroke={INK} strokeWidth="3" {...round} />
        <rect x="145" y="76" width="22" height="16" rx="4" fill={INK} />
        <circle cx="156" cy="84" r="2.4" fill="#f2b632" />
      </>
    ),
  },
  shop: {
    back: "#f2b632",
    art: (
      <>
        <rect x="34" y="24" width="68" height="92" rx="12" fill="#fff" />
        <rect x="42" y="32" width="52" height="52" rx="8" fill="#a8e2df" />
        <path d="M56 50h24l3 26H53Z" fill="#00565a" />
        <path d="M62 54v-6a6 6 0 0 1 12 0v6" stroke={INK} strokeWidth="2.6" {...round} />
        <Line x={42} y={92} w={40} fill={INK} />
        <Line x={42} y={102} w={24} />
        <rect x="110" y="36" width="68" height="92" rx="12" fill="#fff" />
        <rect x="118" y="44" width="52" height="52" rx="8" fill="#f6c3d6" />
        <path d="M133 60h20v20a7 7 0 0 1-7 7h-6a7 7 0 0 1-7-7Z" fill="#db3d7e" />
        <path d="M153 65h4a5 5 0 0 1 0 11h-4" stroke="#db3d7e" strokeWidth="3" {...round} />
        <Line x={118} y={104} w={40} fill={INK} />
        <Line x={118} y={114} w={24} />
      </>
    ),
  },
  contact: {
    back: "#db3d7e",
    art: (
      <>
        <rect x="38" y="26" width="135" height="80" rx="13" fill="#fff" />
        <Person x={67} y={57} r={18} fill="#5e45cd" />
        <Line x={95} y={44} w={60} h={7} fill={INK} />
        <Line x={95} y={58} w={44} />
        <Line x={95} y={69} w={52} />
        <Line x={52} y={88} w={106} />
        <rect x="61" y="96" width="89" height="30" rx="15" fill={INK} />
        <path d="M106 103v12m-5-5 5 5 5-5M98 119h16" stroke="#fff" strokeWidth="2.4" {...round} />
      </>
    ),
  },
  social: {
    back: "#c6f135",
    art: (
      <>
        <path d="m105 76-50-28M105 76l52-32M105 76l-42 40M105 76l50 36" stroke={INK} strokeWidth="2.4" {...round} />
        <Person x={105} y={76} r={26} fill="#00565a" />
        <circle cx="52" cy="46" r="17" fill="#fff" />
        <path d="M52 54c-6-4-9-7-9-10.500a4.6 4.6 0 0 1 9-1.5 4.6 4.6 0 0 1 9 1.500C61 47 58 50 52 54Z" fill="#db3d7e" />
        <circle cx="159" cy="42" r="17" fill={INK} />
        <path d="m154 34 12 8-12 8Z" fill="#fff" />
        <circle cx="60" cy="118" r="17" fill="#5e45cd" />
        <path d="M52 112h16v10H61l-5 4v-4h-4Z" fill="#fff" />
        <circle cx="158" cy="114" r="17" fill="#e65909" />
        <path d="M158 106v16M150 114h16" stroke="#fff" strokeWidth="3" {...round} />
      </>
    ),
  },
  media: {
    back: "#25424e",
    art: (
      <>
        <rect x="36" y="26" width="139" height="99" rx="13" fill="#58c5c2" />
        <path d="M36 98c26-26 42-26 62-6s36 14 77-22v42a13 13 0 0 1-13 13H49a13 13 0 0 1-13-13Z" fill="#008c8d" />
        <circle cx="142" cy="48" r="10" fill="#f2b632" />
        <circle cx="105" cy="72" r="20" fill="#fff" />
        <path d="m99 62 17 10-17 10Z" fill={INK} />
        <rect x="50" y="109" width="111" height="5" rx="2.5" fill="#fff" opacity="0.45" />
        <rect x="50" y="109" width="46" height="5" rx="2.5" fill="#fff" />
        <circle cx="38" cy="40" r="17" fill="#db3d7e" />
        <path d="M35 47V33l9-2v13" stroke="#fff" strokeWidth="2.6" {...round} />
        <circle cx="32.5" cy="47" r="3" fill="#fff" />
        <circle cx="41.5" cy="44" r="3" fill="#fff" />
      </>
    ),
  },
  "short-links": {
    back: "#58c5c2",
    art: (
      <>
        <rect x="22" y="32" width="167" height="32" rx="16" fill="#fff" />
        <Line x={38} y={45} w={134} h={6} />
        <path d="M105 72v14m-6-6 6 6 6-6" stroke={INK} strokeWidth="3" {...round} />
        <rect x="55" y="94" width="101" height="34" rx="17" fill={INK} />
        <g stroke="#c6f135" strokeWidth="2.8" {...round}>
          <path d="M76 107h-3a4.5 4.5 0 0 0 0 9h3M81 107h3a4.5 4.5 0 0 1 0 9h-3M75 111.500h7" />
        </g>
        <Line x={98} y={108.5} w={42} h={6} fill="#fff" />
      </>
    ),
  },
  "media-kit": {
    back: "#c9c0f2",
    art: (
      <>
        <rect x="80" y="22" width="86" height="118" rx="10" fill="#5e45cd" transform="rotate(7 123 81)" />
        <rect x="48" y="22" width="92" height="140" rx="10" fill="#fff" />
        <Person x={69} y={45} r={12} fill="#e65909" />
        <Line x={88} y={38} w={40} h={6} fill={INK} />
        <Line x={88} y={49} w={28} />
        <path d="M60 116V98h12v18ZM78 116V84h12v32ZM96 116V91h12v25ZM114 116V74h12v42Z" fill="#008c8d" />
        <Line x={60} y={125} w={66} />
        <Line x={60} y={136} w={46} />
      </>
    ),
  },
};

export function ToolArt({ id, className }: { id: ToolId; className?: string }) {
  const { back, art } = ART[id];
  return (
    <svg viewBox="0 0 211 151" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <rect width="211" height="151" fill={back} />
      {art}
    </svg>
  );
}

/** The empty page's picture: an open envelope with people in it. */
export function EmptyArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 112 96" className={className} aria-hidden="true">
      <path d="M12 42 56 10l44 32v44a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8Z" fill="#00565a" />
      <rect x="24" y="6" width="64" height="70" rx="8" fill="#fff" stroke={PALE} strokeWidth="1.5" />
      <Person x={38} y={22} r={7} fill="#e65909" />
      <Line x={50} y={19.5} w={28} />
      <Person x={38} y={40} r={7} fill="#5e45cd" />
      <Line x={50} y={37.5} w={20} />
      <path d="M12 44 56 72l44-28v42a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8Z" fill="#008c8d" />
      <circle cx="94" cy="20" r="13" fill="#c6f135" />
      <path d="M94 14v12M88 20h12" stroke={INK} strokeWidth="2.6" {...round} />
    </svg>
  );
}
