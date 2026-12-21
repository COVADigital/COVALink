import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { qrSvg } from "@/features/analytics/qr";

const tint = (token: string, pct: number) => `color-mix(in oklch, var(${token}) ${pct}%, var(--cl-surface))`;

/** The link shortener's feature intro: four cards with a drawing, a title, a line and a button that starts a link. */
export function ShortLinkBento({ base, onStart, disabled }: { base: string; onStart: () => void; disabled: boolean }) {
  const host = base.replace(/^https?:\/\//, "");
  const cards = [
    {
      span: "ed-md:col-span-3",
      bg: tint("--cl-accent", 20),
      art: <ShortenArt host={host} />,
      title: "Drive traffic with short links",
      text: "Turn long addresses into short ones that fit in a bio, a post, an ad or a printed flyer.",
      cta: "Shorten a link",
    },
    {
      span: "ed-md:col-span-2",
      bg: tint("--cl-cat-4", 26),
      art: <QrArt base={base} host={host} />,
      title: "A free QR code for every link",
      text: "Download a QR code for any short link and connect with people online and offline.",
      cta: "Make a QR code",
    },
    {
      span: "ed-md:col-span-2",
      bg: tint("--cl-ok", 18),
      art: <ChannelsArt host={host} />,
      title: "A link for each of your channels",
      text: "Label a link per channel and see which one people actually click.",
      cta: "Shorten a link",
    },
    {
      span: "ed-md:col-span-3",
      bg: tint("--cl-cat-5", 18),
      art: <StatsArt />,
      title: "Click counts without cookies",
      text: "See clicks for the last 7 and 28 days. Nothing is stored about the people who click.",
      cta: "Make a link",
    },
  ];
  return (
    <ul className="grid gap-4 ed-md:grid-cols-5" data-testid="short-link-bento">
      {cards.map((c) => (
        <li key={c.title} className={`grid content-between gap-4 rounded-[1.25rem] p-5 sm:p-6 ${c.span}`} style={{ backgroundColor: c.bg }}>
          <div aria-hidden="true" className="grid h-44 place-items-center overflow-hidden">
            {c.art}
          </div>
          <div className="grid gap-1.5">
            <h3 className="text-base font-medium">{c.title}</h3>
            <p className="max-w-sm text-sm text-cl-ink-2">{c.text}</p>
          </div>
          <Button variant="outline" className="min-h-11 w-fit rounded-full border-cl-ink/25 bg-transparent px-4 sm:min-h-9" onClick={onStart} disabled={disabled}>
            {c.cta}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function ShortenArt({ host }: { host: string }) {
  return (
    <div className="grid w-full max-w-sm gap-3">
      <div className="flex items-center gap-2 rounded-full bg-cl-surface py-1.5 pr-1.5 pl-4 text-xs text-cl-ink-2 shadow-sm">
        <span className="min-w-0 flex-1 truncate">example.com/blog/2026/how-we-plan-the-summer-tour</span>
        <span className="rounded-full bg-cl-accent px-3 py-1 font-medium text-cl-accent-ink">Shorten</span>
      </div>
      <div className="flex w-fit items-center gap-2 justify-self-center rounded-full bg-cl-ink px-4 py-2 text-sm text-cl-canvas shadow-sm">
        {host}summer
        <Copy className="size-3.5" />
      </div>
    </div>
  );
}

function QrArt({ base, host }: { base: string; host: string }) {
  return (
    <div className="grid w-44 justify-items-center gap-1 rounded-2xl bg-white p-3 text-xs text-[#1b2733] shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element -- a generated SVG data URL */}
      <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(`${base}summer`))}`} alt="" width={112} height={112} className="size-28" />
      <span className="max-w-full truncate">{host}summer</span>
    </div>
  );
}

function ChannelsArt({ host }: { host: string }) {
  const rows = ["website", "email", "tiktok", "instagram"];
  return (
    <div className="grid w-full max-w-64 justify-items-center">
      {rows.map((r, i) => (
        <div
          key={r}
          className="-mt-3 flex w-full items-center justify-between gap-2 rounded-full bg-cl-surface px-4 py-2 text-xs shadow-sm first:mt-0"
          style={{ scale: 0.82 + i * 0.06 }}
        >
          <span className="truncate">
            {host}
            {r}
          </span>
          <Copy className="size-3.5 shrink-0" />
        </div>
      ))}
    </div>
  );
}

function StatsArt() {
  return (
    <div className="relative w-full max-w-sm">
      <svg viewBox="0 0 320 140" className="h-auto w-full">
        <path d="M 0 140 L 0 90 C 40 70 60 20 90 30 C 120 40 130 90 170 70 C 210 50 230 20 260 40 C 290 60 300 80 320 70 L 320 140 Z" fill="var(--cl-cat-5)" opacity="0.75" />
        <path d="M 0 140 L 0 115 C 40 105 70 80 100 90 C 140 100 160 120 200 100 C 240 80 270 95 320 100 L 320 140 Z" fill="var(--cl-cat-3)" />
      </svg>
      <div className="absolute top-2 right-2 flex gap-2 text-xs">
        <span className="flex items-center gap-1.5 rounded-full bg-cl-surface px-3 py-1 shadow-sm">
          <span className="size-2 rounded-full bg-[var(--cl-cat-5)]" />7 days
        </span>
        <span className="flex items-center gap-1.5 rounded-full bg-cl-surface px-3 py-1 shadow-sm">
          <span className="size-2 rounded-full bg-[var(--cl-cat-3)]" />
          28 days
        </span>
      </div>
    </div>
  );
}
