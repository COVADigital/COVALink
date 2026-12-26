"use client";

import { ALargeSmall, Contrast, IdCard, Image as ImageIcon, ImagePlus, Palette, Scan, Sparkles, SquareUserRound, Star, TextCursorInput, Type, UserRoundPen, X, type LucideIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentProps } from "react";
import { EditorDialog } from "@/components/editor/content/ui";
import { PILL_INK, ring } from "@/components/editor/content/pill";
import { ChoiceGroup } from "@/components/editor/design/choice-tiles";
import { tileStyle } from "@/components/editor/design/model";
import { MediaPicker, type MediaLibraryState } from "@/components/editor/media-picker";
import { ProfileView, type ViewDocument } from "@/components/profile/profile-view";
import { Switch } from "@/components/ui/switch";
import type { Block } from "@/features/blocks/block";
import { stillUrl } from "@/features/media/layout.mjs";
import { brightnessOf, detailOf, highlightOf, isSmallPhoto, type PictureCheck } from "@/features/media/photo-check";
import { mainColors } from "@/features/themes/hsv";
import type { ThemeInput } from "@/features/themes/schema";
import { suggestLooks, type Look } from "@/features/themes/suggest";
import { arrange, guessPageType, PAGE_TYPES, suggestNext, type Purpose } from "@/features/profiles/page-types";
import { canonicalTheme } from "@/features/themes/theme";
import { isMediaUrl } from "@/lib/validation/media";
import { toViewBlocks } from "../block-items";
import { NextSteps } from "./next-steps";
import { newItems } from "./page-blocks";
import { changesFor, findTips, newColors, recolored, type Changes, type Choices, type Tip, type TipId, type TipInput } from "./tips";

const BIO_LIMIT = 300;

/** What the page's Subscribe and Message parts are drawn from, so the previews match what visitors get. */
type PageServices = Pick<ComponentProps<typeof ProfileView>, "subscribeLive" | "messages" | "share">;

const TIP_TEXT: Record<TipId, { Icon: LucideIcon; title: string; text: string }> = {
  photo: { Icon: UserRoundPen, title: "Use a better photo", text: "This photo replaces the one on your page" },
  hero: { Icon: SquareUserRound, title: "Use a Hero profile image", text: "Show your photo large across the top of your page" },
  colors: { Icon: Palette, title: "Match your colors to your photo", text: "A background from your photo, with text and buttons that stay easy to read" },
  contrast: { Icon: Contrast, title: "Make everything easy to read", text: "Text and button colors that stand out from your background" },
  font: { Icon: Type, title: "Use a clearer text font", text: "Yours is made for headlines and gets hard to read when small. Lora keeps the style" },
  textsize: { Icon: ALargeSmall, title: "Use larger text", text: "Yours is set to small. Medium is easier to read, most of all on a phone" },
  picture: { Icon: ImagePlus, title: "Add a picture to your top link", text: "Helps visitors spot it at a glance" },
  animation: { Icon: Star, title: "Animate your top link", text: "A short pulse draws the eye to it when your page opens" },
  featured: { Icon: Scan, title: "Feature your most-clicked link", text: "Show it as a large picture card" },
  titles: { Icon: TextCursorInput, title: "Give links clear titles", text: "Name links by where they go instead of their web address" },
  bio: { Icon: IdCard, title: "Add a bio", text: "Tell visitors who you are in a sentence or two" },
  icons: { Icon: ImageIcon, title: "Add link icons", text: "Help visitors spot each link at a glance" },
};

/** How many looks each press shows, and at most. */
const LOOKS_STEP = 4;
const LOOKS_MAX = 12;

/** The photo's pixels at a small size. */
function pixelsOf(img: HTMLImageElement, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
}

/** How many link pictures are looked at. */
const PICTURES_MAX = 20;

interface PhotoRead extends PictureCheck {
  /** Up to three main colors. */
  colors: string[];
  brightness: number | null;
}

/** An uploaded picture's colors, and how light, sharp and large it is; null if it can't be read. */
async function readPicture(url: string): Promise<PhotoRead | null> {
  try {
    const img = new Image();
    img.src = stillUrl(url);
    await img.decode();
    const { naturalWidth: width, naturalHeight: height } = img;
    const small = pixelsOf(img, 48, 48);
    const scale = Math.min(1, 256 / Math.max(width, height));
    const [w, h] = [width, height].map((v) => Math.max(1, Math.round(v * scale)));
    return { colors: mainColors(small, 3), brightness: brightnessOf(small), highlight: highlightOf(small), detail: detailOf(pixelsOf(img, w, h), w), width, height };
  } catch {
    return null;
  }
}

/** The links' pictures, by link id; those that can't be read are left out. */
async function readLinkPictures(links: TipInput["links"]): Promise<Record<string, PictureCheck>> {
  const pictured = links.filter((l) => isMediaUrl(l.thumbnail)).slice(0, PICTURES_MAX);
  const read = await Promise.all(pictured.map(async (l) => [l.id, await readPicture(l.thumbnail)] as const));
  return Object.fromEntries(read.flatMap(([id, check]) => (check ? [[id, check]] : [])));
}

/** A look in small: the photo, a title and buttons on its background. */
function LookTile({ theme, photo }: { theme: ThemeInput; photo: string | null }) {
  return (
    <span className="pp-tile" style={tileStyle(theme)} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- the owner's own upload, already resized */}
      {photo && <img src={stillUrl(photo)} alt="" className="size-7 rounded-full object-cover" />}
      <span className="pp-tile-text">Aa</span>
      <span className="pp-tile-btn" />
      <span className="pp-tile-btn" />
    </span>
  );
}

/** A tip that needs a picture from the owner: nothing changes until one is chosen. */
function PickTip({ id, Icon, title, text, chosen, onPick, onClear }: { id: "photo" | "picture"; Icon: LucideIcon; title: string; text: string; chosen: string | undefined; onPick: () => void; onClear: () => void }) {
  const button = `h-11 rounded-xl bg-cl-inset px-4 text-sm font-medium hover:bg-cl-line ed-lg:h-10 ${ring}`;
  const pick = useRef<HTMLButtonElement>(null);
  return (
    <li className="grid gap-4 rounded-3xl bg-cl-surface px-4.5 py-4.5 shadow-[0_1px_3px_rgb(0_0_0/0.06)] ed-md:pr-5.5" data-testid={`tip-${id}`}>
      <div className="flex items-start gap-4">
        <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="text-[0.8125rem] leading-5 font-medium">{title}</p>
          <p className="text-xs leading-4 text-cl-ink-2">{text}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- the owner's own upload, already resized */}
        {chosen && <img src={stillUrl(chosen)} alt="The new picture" className="size-10 shrink-0 rounded-xl object-cover" />}
      </div>
      <div className="flex flex-wrap gap-2">
        <button ref={pick} type="button" onClick={onPick} className={`flex-1 ${button}`}>
          {chosen ? "Change" : id === "photo" ? "Choose a photo" : "Choose a picture"}
        </button>
        {chosen && (
          <button
            type="button"
            className={button}
            onClick={() => {
              // This button goes away with the choice.
              pick.current?.focus();
              onClear();
            }}
          >
            Undo<span className="sr-only"> the new {id === "photo" ? "photo" : "picture"}</span>
          </button>
        )}
      </div>
    </li>
  );
}

/** The page with the changes applied, for the preview only. */
function previewOf(page: ViewDocument, changes: Changes): ViewDocument {
  const added = newItems(changes.add ?? []);
  const blocks = page.blocks.map((b): Block => {
    const change = changes.links[b.id];
    if (!change || b.type !== "link") return b;
    return { ...b, config: { ...b.config, ...change } } as Block;
  });
  return {
    ...page,
    // New blocks show once they have what visitors need, as on the page itself.
    blocks: arrange(blocks, { move: changes.move, top: toViewBlocks(added.top), end: toViewBlocks(added.end) }),
    header: { ...page.header, ...(changes.bio ? { bio: changes.bio } : {}), ...(changes.photo ? { avatarUrl: changes.photo } : {}) },
    theme: changes.theme ? canonicalTheme(changes.theme) : page.theme,
  };
}

const NONE: ReadonlySet<string> = new Set();

type Step = "intro" | "checking" | "tips";

/**
 * The Enhance takeover: an introduction, then the tips that apply to this page
 * beside a live preview of them. Applying puts the switched-on tips into the
 * editor's draft; nothing is saved or published here. Closing discards them.
 */
export function EnhanceTakeover({
  open,
  direct,
  onClose,
  onClosed,
  input,
  next,
  purpose,
  onPurpose,
  page,
  media,
  services,
  verified,
  now,
  onApply,
}: {
  open: boolean;
  /** Skips the introduction. */
  direct: boolean;
  onClose: () => void;
  /** Runs once it has closed, before focus goes back to what opened it. */
  onClosed: (e: Event) => void;
  input: Omit<TipInput, "photoColors" | "photoCheck" | "pictures">;
  /** What the suggestions read of the page and the site. */
  next: Omit<Parameters<typeof suggestNext>[0], "purpose">;
  purpose: Purpose;
  /** Saves the answer at once. When it couldn't be, the last saved one, which is back in place; else null. */
  onPurpose: (next: Purpose) => Promise<Purpose | null>;
  page: ViewDocument;
  media: { library: MediaLibraryState; selectedInEditor: readonly string[] };
  services: PageServices;
  verified: boolean;
  now: number;
  onApply: (changes: Changes) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onClosed}
          data-testid="enhance"
          className="editor-scope fixed inset-0 z-50 flex bg-cl-canvas text-cl-ink outline-none motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0"
        >
          {/* Mounted only while open, so each visit starts afresh. */}
          {open && <Takeover direct={direct} next={next} purpose={purpose} onPurpose={onPurpose} input={input} page={page} media={media} services={services} verified={verified} now={now} onApply={onApply} onClose={onClose} />}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Takeover({ direct, input, next, purpose, onPurpose, page, media, services, verified, now, onApply, onClose }: Omit<Parameters<typeof EnhanceTakeover>[0], "open" | "onClosed">) {
  const [step, setStep] = useState<Step>(direct ? "checking" : "intro");
  const [unsaved, setUnsaved] = useState(false);
  // The kind of page now, also for a photo that is still being read when it changes.
  const typeRef = useRef(purpose.type);
  // A new photo is being read: the colors and looks shown are still the old one's.
  const [readingPhoto, setReadingPhoto] = useState(false);
  const photoRead = useRef<{ photo: string | null; read: PhotoRead | null }>({ photo: null, read: null });
  const [colors, setColors] = useState<string[]>([]);
  const [tips, setTips] = useState<Tip[]>([]);
  const [looks, setLooks] = useState<Look[]>([]);
  const [shown, setShown] = useState(LOOKS_STEP);
  // The tip whose picture is being chosen.
  const [picking, setPicking] = useState<"photo" | "picture" | null>(null);
  const pictures = useRef<Record<string, PictureCheck>>({});
  const reading = useRef(0);
  const looksRef = useRef<HTMLDivElement>(null);
  const [choices, setChoices] = useState<Choices>({ on: new Set(), color: 0, titles: new Set(), bio: "" });
  const [reviewing, setReviewing] = useState(false);
  // Below 75rem the tips and the preview take turns.
  const [view, setView] = useState<"tips" | "preview">("tips");

  const types = page.blocks.filter((b) => b.visible && !b.archived).map((b) => b.type);
  const guess = guessPageType(input.links, types);
  const suggestions = useMemo(() => suggestNext({ ...next, purpose }), [next, purpose]);

  /** Looks for the photo last read, suited to what the page is for (or seems to be). */
  function showLooks(type: Purpose["type"]) {
    if (!input.theme) return;
    const { photo, read } = photoRead.current;
    const seed = [photo, ...input.links.map((l) => l.url)].join("\n");
    const kind = type ?? guess;
    setLooks(suggestLooks({ current: input.theme, colors: read?.colors ?? [], brightness: read?.brightness ?? null, fit: kind && PAGE_TYPES[kind].look, seed }, LOOKS_MAX));
    setShown(LOOKS_STEP);
  }

  /** Saves what the page is for. Another kind of page gets other looks, so a chosen one is let go. */
  async function choosePurpose(answer: Purpose) {
    const show = ({ type }: Purpose) => {
      const same = type === typeRef.current;
      typeRef.current = type;
      // What was chosen from the old suggestions may mean something else among the new ones.
      setChoices((c) => ({ ...c, next: undefined, ...(same ? {} : { look: undefined }) }));
      if (!same) showLooks(type);
    };
    setUnsaved(false);
    show(answer);
    const back = await onPurpose(answer);
    if (!back) return;
    show(back);
    setUnsaved(true);
  }

  /** Works out the tips and looks for the page with `photo`, and what is switched on. */
  async function analyze(photo: string | null) {
    const run = ++reading.current;
    const read = photo ? await readPicture(photo) : null;
    // Another photo was chosen meanwhile.
    if (run !== reading.current) return null;
    const photoColors = newColors(input.theme, read?.colors ?? []);
    const found = findTips({ ...input, photo, photoColors, photoCheck: read, pictures: pictures.current });
    setColors(photoColors);
    photoRead.current = { photo, read };
    showLooks(typeRef.current);
    return { found, small: read !== null && isSmallPhoto(read) };
  }

  async function check() {
    setStep("checking");
    pictures.current = await readLinkPictures(input.links);
    const result = await analyze(input.photo);
    if (!result) return;
    const { found } = result;
    setTips(found);
    setChoices({ on: new Set(found.flatMap((t) => (t.off ? [] : [t.id]))), color: 0, titles: new Set(Object.keys(found.find((t) => t.id === "titles")?.links ?? {})), bio: "" });
    setStep("tips");
  }

  /** Another photo, or the page's own again: its colors and looks are worked out afresh, and the other choices stay. */
  async function choosePhoto(photo: string | undefined) {
    setChoices((c) => ({ ...c, photo, look: undefined, color: 0 }));
    setReadingPhoto(true);
    const result = await analyze(photo ?? input.photo);
    if (!result) return;
    setReadingPhoto(false);
    const { found, small } = result;
    // The Photo tip stays while it holds a choice, so it can be changed back.
    setTips(!photo || found.some((t) => t.id === "photo") ? found : [{ id: "photo", links: {} }, ...found]);
    setChoices((c) => {
      const on = new Set(c.on);
      for (const t of found) if (!tips.some((old) => old.id === t.id) && !t.off) on.add(t.id);
      // Hero waits for a photo large enough, then comes on by itself.
      if (small) on.delete("hero");
      else if (tips.some((t) => t.id === "hero" && t.off)) on.add("hero");
      // Picked while the photo was being read, from the old one's.
      return { ...c, on, look: undefined, color: 0 };
    });
  }

  // From the checklist it starts with the question, once.
  const start = useEffectEvent(() => direct && void check());
  // eslint-disable-next-line react-hooks/set-state-in-effect -- it reads the page's pictures, outside React
  useEffect(() => void start(), []);

  // Show more adds looks under the earlier ones; move on to the first new one, as its button may be gone.
  useEffect(() => {
    if (shown > LOOKS_STEP) looksRef.current?.querySelector<HTMLInputElement>(`input[value="${shown - LOOKS_STEP}"]`)?.focus();
  }, [shown]);

  const changes = useMemo(() => changesFor(tips, choices, { theme: input.theme, photoColors: colors }, suggestions), [tips, choices, input.theme, colors, suggestions]);
  const preview = useMemo(() => previewOf(page, changes), [page, changes]);
  const toggle = (id: TipId, on: boolean) =>
    setChoices((c) => {
      const next = new Set(c.on);
      if (on) next.add(id);
      else next.delete(id);
      return { ...c, on: next };
    });
  const titlesTip = tips.find((t) => t.id === "titles");
  const nothingOn = !(Object.keys(changes.links).length || changes.theme || changes.bio || changes.photo || changes.move || changes.add);

  return (
    <div className="grid min-h-0 w-full ed-lg:grid-cols-2">
      <DialogPrimitive.Close asChild>
        <button type="button" aria-label="Close Enhance" className={`absolute top-3 right-3 z-10 grid size-11 place-items-center rounded-full text-cl-ink hover:bg-cl-inset ed-lg:top-2.5 ed-lg:right-4.5 ed-lg:size-9 ${ring}`}>
          <X className="size-4.5" aria-hidden="true" />
        </button>
      </DialogPrimitive.Close>

      {step === "intro" && (
        <>
          <div className="flex min-h-0 flex-col justify-center gap-5 overflow-y-auto px-6 py-16 ed-md:px-9">
            <DialogPrimitive.Title className="text-[2.25rem] leading-tight font-bold tracking-tight">Give your page a fresh look.</DialogPrimitive.Title>
            <p className="max-w-118 text-sm leading-relaxed">
              See a few suggestions worked out from your own page: a bolder photo, colors taken from your picture, clearer link titles and more.
              You choose which ones to keep, and nothing goes live until you publish.
            </p>
            <button type="button" className={`${PILL_INK} justify-self-start self-start px-5 font-semibold`} onClick={() => void check()} autoFocus>
              Preview tips
            </button>
          </div>
          <div className="relative hidden overflow-hidden bg-cl-accent ed-lg:grid ed-lg:place-items-center" aria-hidden="true">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_60%_45%,rgb(255_255_255/0.28),transparent_55%)]" />
            <div className="relative rotate-[8deg]">
              <div className="h-[min(33rem,calc(100dvh-8rem))] w-76.75 overflow-hidden rounded-[1.75rem] shadow-[0_0_0_6px_rgb(255_255_255/0.35),0_0_80px_rgb(255_255_255/0.55)]">
                <div className="pointer-events-none h-[calc(100%/0.7872)] w-97.5 origin-top-left scale-[0.7872] overflow-hidden" inert>
                  <ProfileView document={page} {...services} verified={verified} mode="preview" now={now} />
                </div>
              </div>
              <span className="absolute top-16 -left-20 flex -rotate-[8deg] items-center gap-2 rounded-full bg-cl-surface px-6 py-3.5 text-xl font-semibold shadow-[0_0_40px_rgb(255_255_255/0.9)]">
                <Sparkles className="size-5.5 text-cl-accent" />
                Enhance
              </span>
            </div>
          </div>
        </>
      )}

      {step === "checking" && (
        <>
          <div className="grid min-h-0 place-items-center px-6" role="status">
            <DialogPrimitive.Title className="sr-only">Enhance</DialogPrimitive.Title>
            <span className="grid size-16 place-items-center rounded-full bg-cl-accent/15 shadow-[0_0_32px_var(--cl-accent)] motion-safe:animate-pulse">
              <Sparkles className="size-6 text-cl-accent" aria-hidden="true" />
            </span>
            <p className="absolute bottom-12 text-sm ed-lg:left-1/4 ed-lg:-translate-x-1/2">Checking your page…</p>
          </div>
          <PreviewPane page={page} services={services} verified={verified} now={now} glow />
        </>
      )}

      {step === "tips" && (
        <>
          <div className={`flex min-h-0 flex-col px-4 pt-14 ed-md:px-13.5 ed-lg:pt-12 ${view === "preview" ? "max-ed-lg:hidden" : ""}`}>
            <DialogPrimitive.Title tabIndex={-1} autoFocus className="text-[1.375rem] leading-7 font-bold tracking-tight outline-none">
              {tips.length ? "Your tips are ready" : "Your page already follows every tip"}
            </DialogPrimitive.Title>
            <p className="mt-1.5 max-w-136 text-[0.9375rem] leading-snug text-cl-ink-2">
              {tips.length
                ? "Switch off any you don't want, then apply the rest to your draft. Nothing goes live until you publish."
                : looks.length
                  ? "You can still add something or try a new look. Nothing goes live until you publish."
                  : suggestions.length
                    ? "You can still add something. Nothing goes live until you publish."
                    : "There's nothing to suggest right now. Come back after you change your page."}
            </p>
              <div className="-mx-1 mt-5 grid min-h-0 flex-1 content-start gap-2.5 overflow-y-auto px-1 pt-1 pb-4 [scrollbar-width:thin]">
              <NextSteps
                purpose={purpose}
                guess={guess}
                failed={unsaved}
                onPurpose={(p) => void choosePurpose(p)}
                suggestions={suggestions}
                chosen={choices.next ?? NONE}
                onChoose={(id, on) =>
                  setChoices((c) => {
                    const chosen = new Set(c.next);
                    if (on) chosen.add(id);
                    else chosen.delete(id);
                    return { ...c, next: chosen };
                  })
                }
              />
              {looks.length > 0 && input.theme && (
                <div ref={looksRef} className="grid gap-3 rounded-3xl bg-cl-surface px-4.5 py-4.5 shadow-[0_1px_3px_rgb(0_0_0/0.06)] ed-md:px-5.5" data-testid="looks">
                  <ChoiceGroup
                    legend="Looks for you"
                    name="enhance-look"
                    variant="tiles"
                    wrap
                    className="grid-cols-3 gap-x-2 gap-y-3 ed-md:grid-cols-5"
                    testId="look"
                    value={choices.look ? String(looks.findIndex((l) => l.theme === choices.look)) : "keep"}
                    choices={[
                      { value: "keep", label: "Keep my look", preview: <LookTile theme={input.theme} photo={choices.photo ?? input.photo} /> },
                      ...looks.slice(0, shown).map((l, i) => ({ value: String(i), label: <><span className="sr-only">{`Look ${i + 1}: `}</span>{l.reason}</>, preview: <LookTile theme={l.theme} photo={choices.photo ?? input.photo} /> })),
                    ]}
                    onChange={(v) => setChoices((s) => ({ ...s, look: looks[Number(v)]?.theme }))}
                  />
                  {shown < looks.length && (
                    <button type="button" onClick={() => setShown((n) => n + LOOKS_STEP)} className={`h-11 w-full rounded-xl bg-cl-inset text-sm font-medium hover:bg-cl-line ed-lg:h-10 ${ring}`}>
                      Show more
                    </button>
                  )}
                </div>
              )}
              {tips.length > 0 && (
              <ul className="grid gap-2.5" aria-label="Tips">
                {tips.map((tip) => {
                  const { Icon, title, text } = TIP_TEXT[tip.id];
                  if (tip.id === "photo" || tip.id === "picture") {
                    const id = tip.id;
                    const link = input.links.find((l) => l.id === tip.link?.id);
                    return (
                      <PickTip
                        key={id}
                        id={id}
                        Icon={Icon}
                        title={tip.link?.replace ? "Use a better link picture" : title}
                        text={tip.found ?? (link?.title.trim() ? `Helps visitors spot “${link.title.trim()}” at a glance` : text)}
                        chosen={choices[id]}
                        onPick={() => setPicking(id)}
                        onClear={() => (id === "photo" ? void choosePhoto(undefined) : setChoices((c) => ({ ...c, picture: undefined })))}
                      />
                    );
                  }
                  // A chosen look brings its own colors and fonts.
                  const replaced = ((tip.id === "colors" || tip.id === "font") && choices.look !== undefined) || (tip.id === "contrast" && recolored(tips, choices));
                  const on = choices.on.has(tip.id) && !replaced;
                  const switchId = `tip-${tip.id}`;
                  return (
                    <li key={tip.id} className="grid gap-4 rounded-3xl bg-cl-surface px-4.5 py-4.5 shadow-[0_1px_3px_rgb(0_0_0/0.06)] ed-md:pr-5.5" data-testid={`tip-${tip.id}`}>
                      <div className="flex items-start gap-4">
                        <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                        <label htmlFor={switchId} className="grid min-w-0 flex-1 gap-0.5">
                          <span className="text-[0.8125rem] leading-5 font-medium">{title}</span>
                          <span className="text-xs leading-4 text-cl-ink-2">{replaced ? (tip.id === "contrast" ? "Your new colors already fix this" : `The look you chose sets the ${tip.id === "font" ? "fonts" : "colors"}`) : (tip.found ?? text)}</span>
                        </label>
                        <Switch id={switchId} checked={on} disabled={replaced} onCheckedChange={(v) => toggle(tip.id, v)} className="mt-1.5 after:-inset-y-3.5" />
                      </div>
                      {tip.id === "colors" && (
                        <div role="radiogroup" aria-label="Background color" className="flex gap-2">
                          {colors.map((c, i) => (
                            <button
                              key={c}
                              type="button"
                              role="radio"
                              aria-checked={choices.color === i}
                              aria-label={`Color ${i + 1} of ${colors.length}`}
                              disabled={!on}
                              onClick={() => setChoices((s) => ({ ...s, color: i }))}
                              className={`relative size-8 rounded-full border border-black/10 after:absolute after:-inset-1.5 disabled:opacity-50 aria-checked:shadow-[0_0_0_2px_var(--cl-surface),0_0_0_4px_var(--cl-ink)] ${ring} focus-visible:ring-offset-4`}
                              style={{ background: c }}
                            />
                          ))}
                        </div>
                      )}
                      {tip.id === "titles" && (
                        <button type="button" disabled={!on} onClick={() => setReviewing(true)} className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-cl-inset text-sm font-medium hover:bg-cl-line disabled:opacity-50 ${ring}`}>
                          <Sparkles className="size-4" aria-hidden="true" />
                          Review changes
                        </button>
                      )}
                      {tip.id === "bio" && (
                        <div className="grid gap-1">
                          <textarea
                            aria-label="Your bio"
                            rows={3}
                            maxLength={BIO_LIMIT}
                            disabled={!on}
                            value={choices.bio}
                            onChange={(e) => setChoices((s) => ({ ...s, bio: e.target.value }))}
                            placeholder="Who you are and what visitors find here"
                            className="w-full resize-y rounded-2xl border border-cl-line-strong bg-cl-surface px-4 py-2.5 text-sm outline-none focus-visible:border-cl-accent focus-visible:ring-2 focus-visible:ring-cl-accent/40 disabled:opacity-50 max-ed-lg:text-base"
                          />
                          <p className="px-1 text-right text-xs text-cl-ink-2 tabular-nums">
                            <span className="sr-only">Characters used: </span>
                            {choices.bio.length}/{BIO_LIMIT}
                          </p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
              </div>
            <div className="mt-auto grid gap-2 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              {tips.length + suggestions.length + looks.length > 0 ? (
                <button
                  type="button"
                  disabled={nothingOn || readingPhoto}
                  onClick={() => {
                    onApply(changes);
                    onClose();
                  }}
                  className={`${PILL_INK} h-10 w-full text-[0.9375rem] font-semibold`}
                >
                  <Sparkles aria-hidden="true" />
                  {tips.length > 0 ? "Apply tips" : changes.move || changes.add || !looks.length ? "Apply changes" : "Apply look"}
                </button>
              ) : (
                <DialogPrimitive.Close className={`${PILL_INK} h-10 w-full text-[0.9375rem] font-semibold`}>Close</DialogPrimitive.Close>
              )}
              <button type="button" onClick={() => setView("preview")} className="h-11 text-sm font-medium underline-offset-2 hover:underline ed-lg:hidden">
                Show preview
              </button>
            </div>
          </div>
          <PreviewPane page={preview} services={services} verified={verified} now={now} hidden={view === "tips"} onBack={() => setView("tips")} />
        </>
      )}

      {picking && (
        <EditorDialog open onClose={() => setPicking(null)} title={picking === "photo" ? "Profile image" : "Link picture"} width="max-w-120">
          <div className="grid gap-4 overflow-y-auto px-5 pb-5">
            <MediaPicker
              kind={picking === "photo" ? "photo" : "background"}
              nouns={{ noun: "image", plural: "images" }}
              next="Apply your tips to use it."
              testId="enhance"
              id="enhance-upload"
              label="Your images"
              value={choices[picking]}
              onSelect={(url) => (picking === "photo" ? void choosePhoto(url) : setChoices((c) => ({ ...c, picture: url })))}
              library={media.library}
              selectedInEditor={[...media.selectedInEditor, ...[choices.photo, choices.picture].filter((u) => u !== undefined)]}
              disabled={false}
            />
            <button type="button" className={`${PILL_INK} justify-self-end px-4`} onClick={() => setPicking(null)}>
              Done
            </button>
          </div>
        </EditorDialog>
      )}

      {titlesTip && (
        <EditorDialog open={reviewing} onClose={() => setReviewing(false)} title="Review link titles">
          <div className="grid gap-4 overflow-y-auto px-6 pb-5">
          <ul className="grid gap-2 pt-1">
            {Object.entries(titlesTip.links).map(([id, change]) => {
              const link = input.links.find((l) => l.id === id);
              if (!link) return null;
              const kept = choices.titles.has(id);
              return (
                <li key={id}>
                  <label className="flex cursor-pointer items-center gap-3 py-1">
                    <span className="grid min-w-0 flex-1 text-xs leading-4">
                      <span className="truncate text-cl-ink-2 line-through">{link.title}</span>
                      <span className="truncate">{change.title}</span>
                    </span>
                    <input
                      type="checkbox"
                      className="size-4.5 accent-cl-ink"
                      checked={kept}
                      aria-label={`Use “${change.title}” instead of “${link.title}”`}
                      onChange={() =>
                        setChoices((s) => {
                          const titles = new Set(s.titles);
                          if (kept) titles.delete(id);
                          else titles.add(id);
                          return { ...s, titles };
                        })
                      }
                    />
                  </label>
                </li>
              );
            })}
          </ul>
          <button type="button" className={`${PILL_INK} justify-self-end px-4`} onClick={() => setReviewing(false)}>
            Done
          </button>
          </div>
        </EditorDialog>
      )}
    </div>
  );
}

/** The page as it would look, in a phone-sized frame on a dotted backdrop. */
function PreviewPane({ page, services, verified, now, glow = false, hidden = false, onBack }: { page: ViewDocument; services: PageServices; verified: boolean; now: number; glow?: boolean; hidden?: boolean; onBack?: () => void }) {
  return (
    <section
      aria-label="Preview"
      className={`relative flex min-h-0 flex-col items-center justify-center gap-3 bg-cl-inset bg-[radial-gradient(var(--cl-line-strong)_1px,transparent_1px)] bg-size-[1rem_1rem] px-4 pt-16 pb-6 ed-lg:pt-6 ${hidden ? "max-ed-lg:hidden" : ""} ${glow ? "max-ed-lg:hidden" : ""}`}
    >
      {onBack && (
        <button type="button" onClick={onBack} className="absolute top-3 left-3 h-11 rounded-full px-4 text-sm font-medium hover:bg-cl-line ed-lg:hidden">
          Back to tips
        </button>
      )}
      <div
        data-testid="enhance-preview"
        className={`h-[min(47.5rem,calc(100dvh-9.75rem))] w-[min(21.875rem,100%)] overflow-hidden rounded-2xl ring-1 ring-cl-line transition-shadow duration-500 ${glow ? "shadow-[0_0_48px_12px_color-mix(in_srgb,var(--cl-accent)_55%,transparent)]" : "shadow-[0_8px_32px_rgb(0_0_0/0.08)]"}`}
      >
        <div className="h-[calc(100%/0.8974)] w-97.5 origin-top-left scale-[0.8974] overflow-y-auto [scrollbar-width:thin]">
          <ProfileView document={page} {...services} verified={verified} mode="preview" now={now} />
        </div>
      </div>
    </section>
  );
}
