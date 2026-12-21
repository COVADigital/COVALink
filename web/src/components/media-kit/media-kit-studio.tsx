"use client";

import { ArrowRight, Download, Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormAlert, FormField } from "@/components/auth/form-field";
import { SocialMark } from "@/components/profile/social-mark";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { getSocialPlatform } from "@/features/blocks/social-platforms";
import { fillFromProfileAction, saveMediaKitAction } from "@/features/media-kit/actions";
import { FILLABLE_PLATFORMS, KIT_PERIODS, KIT_PLATFORMS, kitPlatformLabel, MAX_RATES, mediaKitSchema, type KitPlatform, type MediaKit } from "@/features/media-kit/kit";
import type { KitStats } from "@/features/media-kit/stats";
import { MediaKitView } from "./media-kit-view";

/** Form state: numbers stay as typed until the kit is checked. */
interface Row {
  platform: KitPlatform;
  followers: string;
  avgViews: string;
  engagement: string;
  asOf: string;
  url: string;
  /** "profile" while the count, link and date are as the server read them (`proof` is its signature); editing any resets it. */
  source: "typed" | "profile";
  proof: string;
}
interface Draft {
  shared: boolean;
  intro: string;
  rows: Row[];
  primary: KitPlatform | null;
  rates: { label: string; price: string }[];
  email: string;
  periodDays: (typeof KIT_PERIODS)[number];
}

const FEATURED: KitPlatform[] = ["instagram", "tiktok", "youtube"];
const today = () => new Date().toISOString().slice(0, 10);
const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[,\s]/g, "")));

function toDraft(kit: MediaKit): Draft {
  const s = (n: number | null) => (n === null ? "" : String(n));
  return {
    shared: kit.shared,
    intro: kit.intro,
    rows: kit.platforms.map((p) => ({ platform: p.platform, followers: String(p.followers), avgViews: s(p.avgViews), engagement: s(p.engagement), asOf: p.asOf, url: p.url, source: p.source, proof: p.proof })),
    primary: kit.primary,
    rates: kit.rates,
    email: kit.email,
    periodDays: kit.periodDays,
  };
}

function check(d: Draft, ready: boolean) {
  return mediaKitSchema.safeParse({
    ready,
    shared: d.shared,
    intro: d.intro,
    platforms: d.rows.map((r) => ({ platform: r.platform, followers: num(r.followers) ?? Number.NaN, avgViews: num(r.avgViews), engagement: num(r.engagement), asOf: r.asOf, url: r.url.trim(), source: r.source, proof: r.proof })),
    primary: d.primary,
    rates: d.rates,
    email: d.email.trim(),
    periodDays: d.periodDays,
  });
}

function errorsOf(result: ReturnType<typeof check>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!result.success) for (const i of result.error.issues) out[i.path.join(".")] ??= i.message;
  return out;
}

/**
 * The media kit in the dashboard: an intro, then two setup steps (social numbers, then about you), then an editor
 * with the live kit beside it. Saving sends the whole kit; the server checks it again.
 */
export function MediaKitStudio({
  profileId,
  saved,
  stats,
  name,
  handle,
  pageUrl,
  kitUrl,
  avatarUrl,
  published,
  canFill,
}: {
  profileId: string;
  saved: MediaKit;
  stats: Record<number, KitStats>;
  name: string;
  handle: string;
  pageUrl: string;
  kitUrl: string;
  avatarUrl?: string;
  published: boolean;
  /** The admin allows reading public profiles ("Fill from profile"). */
  canFill: boolean;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"intro" | 1 | 2 | "edit">(saved.ready ? "edit" : "intro");
  const [draft, setDraft] = useState<Draft>(() => toDraft(saved));
  const [touched, setTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [pending, startTransition] = useTransition();
  const result = check(draft, true);
  const errors = touched ? errorsOf(result) : {};
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const fillRow = (platform: KitPlatform, url: string, patch: Partial<Row>) =>
    setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.platform === platform && r.url === url ? { ...r, ...patch } : r)) }));
  const dirty = JSON.stringify(toDraft(saved)) !== JSON.stringify(draft);

  function save(after?: () => void) {
    setTouched(true);
    const parsed = check(draft, true);
    if (!parsed.success) {
      setFormError("Check the highlighted fields.");
      return;
    }
    setFormError(null);
    startTransition(async () => {
      const res = await saveMediaKitAction({ profileId, kit: parsed.data }).catch(() => null);
      if (!res?.ok) return setFormError(res?.error ?? "Couldn't reach the server. Check your connection and try again.");
      setStatus("Media kit saved.");
      // Show what was saved (numbers tidied, labels checked), unless something was edited meanwhile.
      setDraft((d) => (d === draft ? toDraft(res.data) : d));
      after?.();
      router.refresh();
    });
  }

  if (phase === "intro") return <Hero onStart={() => setPhase(1)} />;

  const platformsOk = Object.keys(errorsOf(result)).every((k) => !k.startsWith("platforms") && k !== "primary");
  const aboutOk = Object.keys(errorsOf(result)).every((k) => k !== "intro" && k !== "email");

  if (phase === 1 || phase === 2) {
    const ok = phase === 1 ? platformsOk : aboutOk;
    return (
      <div className="grid min-h-[calc(100dvh-12rem)] grid-rows-[1fr_auto]">
        <div className="mx-auto grid w-full max-w-xl content-start gap-6 py-6">
          <div className="grid gap-2">
            <p className="text-sm text-cl-ink-2">Step {phase} of 2</p>
            <h2 className="text-2xl font-semibold tracking-tight" tabIndex={-1} autoFocus>
              {phase === 1 ? "Add your social numbers" : "Introduce yourself"}
            </h2>
            <p className="text-sm text-cl-ink-2">
              {phase === 1
                ? "Type in your follower counts from each app. Brands see them labelled as your own numbers, with the date."
                : "Tell brands who you are and how to reach you. Your page numbers come from COVALink."}
            </p>
          </div>
          <FormAlert message={formError} />
          {phase === 1 ? <PlatformFields draft={draft} set={set} errors={errors} featured canFill={canFill} fillRow={fillRow} /> : <AboutFields draft={draft} set={set} errors={errors} />}
        </div>
        <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-3 border-t border-cl-line bg-cl-canvas px-4 py-3 sm:-mx-6 sm:px-6">
          <Button variant="outline" className="min-h-11 rounded-full px-5 sm:min-h-9" onClick={() => setPhase(phase === 1 ? "intro" : 1)} disabled={pending}>
            Back
          </Button>
          <Button
            className="min-h-11 rounded-full px-5 sm:min-h-9"
            disabled={!ok || pending}
            onClick={() => (phase === 1 ? setPhase(2) : save(() => setPhase("edit")))}
          >
            {phase === 1 ? (draft.rows.length ? "Continue" : "Skip for now") : pending ? "Creating…" : "Create media kit"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6 ed-lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] ed-lg:items-start">
      <form
        noValidate
        onSubmit={(e) => (e.preventDefault(), save())}
        className="grid gap-6 rounded-cl-lg border border-cl-line bg-cl-surface p-5"
        data-testid="media-kit-form"
      >
        <FormAlert message={formError} />
        <p role="status" className="sr-only">
          {status}
        </p>
        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="kit-shared" className="text-base font-medium">
              Share my media kit
            </Label>
            <Switch id="kit-shared" checked={draft.shared} onCheckedChange={(shared) => set({ shared })} />
          </div>
          <p className="text-sm text-cl-ink-2">
            {draft.shared ? (
              <>
                After you save, anyone with the link can see it:{" "}
                <a href={kitUrl} target="_blank" rel="noopener" className="text-cl-accent underline underline-offset-4">
                  {kitUrl.replace(/^https?:\/\//, "")}
                </a>
                . It&apos;s hidden from search engines. Print it from your browser to save a PDF.
              </>
            ) : (
              "Off: only you can see it here."
            )}
          </p>
          {draft.shared && !published && <p className="text-sm text-cl-warn">Publish your profile first: the media kit is shared only while your page is published.</p>}
        </div>
        <Section title="About you">
          <AboutFields draft={draft} set={set} errors={errors} />
        </Section>
        <Section title="Social numbers">
          <PlatformFields draft={draft} set={set} errors={errors} canFill={canFill} fillRow={fillRow} />
        </Section>
        <Section title="Rates (optional)">
          <RateFields draft={draft} set={set} errors={errors} />
        </Section>
        <div className="sticky bottom-0 -mx-5 -mb-5 flex items-center justify-end gap-3 rounded-b-cl-lg border-t border-cl-line bg-cl-surface px-5 py-3">
          {dirty && <span className="text-sm text-cl-ink-2">Unsaved changes</span>}
          <Button type="submit" className="min-h-11 rounded-full px-5 sm:min-h-9" disabled={pending || !dirty}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
      <div className="grid gap-2">
        <p className="text-sm font-medium text-cl-ink-2">Preview</p>
        <div className="rounded-cl-lg bg-cl-inset p-4 sm:p-6">
          <MediaKitView
            preview
            name={name}
            handle={handle}
            pageUrl={pageUrl}
            avatarUrl={avatarUrl}
            kit={result.success ? result.data : { ...saved, intro: draft.intro, email: draft.email }}
            stats={stats[draft.periodDays]}
          />
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-4 border-t border-cl-line pt-5">
      <legend className="float-left mb-1 text-base font-medium">{title}</legend>
      {children}
    </fieldset>
  );
}

type FieldProps = { draft: Draft; set: (p: Partial<Draft>) => void; errors: Record<string, string> };

function AboutFields({ draft, set, errors }: FieldProps) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="kit-intro">Intro</Label>
        <Textarea
          id="kit-intro"
          rows={4}
          maxLength={500}
          placeholder="Who you are, what you make and who follows you."
          value={draft.intro}
          onChange={(e) => set({ intro: e.target.value })}
          aria-invalid={errors.intro ? true : undefined}
          aria-describedby={errors.intro ? "kit-intro-error" : undefined}
        />
        {errors.intro && (
          <p id="kit-intro-error" className="text-xs text-destructive">
            {errors.intro}
          </p>
        )}
      </div>
      <FormField
        id="kit-email"
        type="email"
        label="Email for brands (optional)"
        autoComplete="email"
        value={draft.email}
        onChange={(e) => set({ email: e.target.value })}
        error={errors.email}
        hint="Adds a Contact me button. It's shown on your shared kit."
      />
      <div className="grid gap-1.5">
        <Label htmlFor="kit-period">Page numbers to show</Label>
        <select
          id="kit-period"
          value={draft.periodDays}
          onChange={(e) => set({ periodDays: Number(e.target.value) as Draft["periodDays"] })}
          className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm sm:h-10"
        >
          {KIT_PERIODS.map((d) => (
            <option key={d} value={d}>
              Last {d} days
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function PlatformFields({ draft, set, errors, featured, canFill, fillRow }: FieldProps & { featured?: boolean; canFill: boolean; fillRow: (platform: KitPlatform, url: string, patch: Partial<Row>) => void }) {
  const listed = new Set(draft.rows.map((r) => r.platform));
  const offer = (featured ? [...FEATURED, ...KIT_PLATFORMS.filter((p) => !FEATURED.includes(p))] : KIT_PLATFORMS).filter((p) => !listed.has(p));
  const [extra, setExtra] = useState<KitPlatform | "">("");
  const add = (platform: KitPlatform) =>
    set({ rows: [...draft.rows, { platform, followers: "", avgViews: "", engagement: "", asOf: today(), url: "", source: "typed", proof: "" }], primary: draft.primary ?? platform });
  // A number, link or date the owner changes is theirs, no longer what the profile showed.
  const retype = (i: number, patch: Partial<Row>) => {
    setFillNote(null);
    update(i, { ...patch, source: "typed", proof: "" });
  };
  const update = (i: number, patch: Partial<Row>) => set({ rows: draft.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const [filling, setFilling] = useState<KitPlatform | null>(null);
  const [fillNote, setFillNote] = useState<{ platform: KitPlatform; ok: boolean; text: string } | null>(null);
  // The answer goes to that platform's row as it is by then, and only while it still has the link that was read.
  async function fill(platform: KitPlatform, url: string) {
    setFilling(platform);
    setFillNote(null);
    const res = await fillFromProfileAction({ platform, url }).catch(() => null);
    setFilling(null);
    if (!res?.ok) return setFillNote({ platform, ok: false, text: res?.error ?? "Couldn't reach the server. Check your connection and try again." });
    fillRow(platform, url, { followers: String(res.data.followers), asOf: res.data.asOf, proof: res.data.proof, source: "profile" });
    setFillNote({ platform, ok: true, text: `Filled ${res.data.followers.toLocaleString("en-US")} followers from your profile.` });
  }
  const remove = (i: number) => {
    const rows = draft.rows.filter((_, j) => j !== i);
    set({ rows, primary: rows.some((r) => r.platform === draft.primary) ? draft.primary : (rows[0]?.platform ?? null) });
  };
  return (
    <div className="grid gap-3">
      {draft.rows.map((r, i) => {
        const e = (k: string) => errors[`platforms.${i}.${k}`];
        return (
          <div key={r.platform} className="grid gap-3 rounded-cl-md border border-cl-line p-4" data-testid="kit-platform-row">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-medium">
                <SocialMark platform={r.platform} className="size-6" />
                {kitPlatformLabel(r.platform)}
              </span>
              <Button type="button" variant="ghost" size="icon" className="size-11 rounded-full sm:size-9" aria-label={`Remove ${kitPlatformLabel(r.platform)}`} onClick={() => remove(i)}>
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
            <div className="grid gap-2">
              <FormField
                id={`kit-${r.platform}-url`}
                label="Profile link (optional)"
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder={getSocialPlatform(r.platform)?.placeholder}
                value={r.url}
                readOnly={filling === r.platform}
                onChange={(ev) => retype(i, { url: ev.target.value })}
                error={e("url")}
              />
              {canFill && FILLABLE_PLATFORMS.includes(r.platform) && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-fit rounded-full px-4 sm:min-h-8"
                  disabled={!r.url.trim() || filling !== null}
                  onClick={() => void fill(r.platform, r.url)}
                >
                  {filling === r.platform ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Download aria-hidden="true" />}
                  {filling === r.platform ? "Reading your profile…" : "Fill from profile"}
                </Button>
              )}
              <p role="status" className={`text-sm ${fillNote?.ok === false ? "text-cl-warn" : "text-cl-ink-2"}`}>
                {fillNote?.platform === r.platform ? fillNote.text : ""}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id={`kit-${r.platform}-followers`} label="Followers" inputMode="numeric" value={r.followers} readOnly={filling === r.platform} onChange={(ev) => retype(i, { followers: ev.target.value })} error={e("followers")} />
              <FormField id={`kit-${r.platform}-views`} label="Average views (optional)" inputMode="numeric" value={r.avgViews} onChange={(ev) => update(i, { avgViews: ev.target.value })} error={e("avgViews")} />
              <FormField id={`kit-${r.platform}-engagement`} label="Engagement % (optional)" inputMode="decimal" value={r.engagement} onChange={(ev) => update(i, { engagement: ev.target.value })} error={e("engagement")} />
              <FormField id={`kit-${r.platform}-asof`} type="date" label="As of" value={r.asOf} max={today()} readOnly={filling === r.platform} onChange={(ev) => retype(i, { asOf: ev.target.value })} error={e("asOf")} />
            </div>
          </div>
        );
      })}
      {featured &&
        offer
          .filter((p) => FEATURED.includes(p))
          .map((p) => (
            <div key={p} className="flex items-center justify-between gap-3 rounded-cl-md border border-cl-line px-4 py-3">
              <span className="flex items-center gap-2">
                <SocialMark platform={p} className="size-6" />
                Add your {kitPlatformLabel(p)}
              </span>
              <Button type="button" className="min-h-11 rounded-full px-4 sm:min-h-8" onClick={() => add(p)} aria-label={`Add ${kitPlatformLabel(p)}`}>
                Add
              </Button>
            </div>
          ))}
      {offer.some((p) => !featured || !FEATURED.includes(p)) && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor="kit-add-platform">{featured ? "Another platform" : "Add a platform"}</Label>
            <select id="kit-add-platform" value={extra} onChange={(e) => setExtra(e.target.value as KitPlatform | "")} className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm sm:h-10">
              <option value="">Choose…</option>
              {offer
                .filter((p) => !featured || !FEATURED.includes(p))
                .map((p) => (
                  <option key={p} value={p}>
                    {kitPlatformLabel(p)}
                  </option>
                ))}
            </select>
          </div>
          <Button type="button" variant="outline" className="min-h-11 rounded-full px-4 sm:min-h-10" disabled={!extra} onClick={() => extra && (add(extra), setExtra(""))}>
            <Plus aria-hidden="true" />
            Add
          </Button>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="kit-primary">Main account</Label>
        <select
          id="kit-primary"
          value={draft.primary ?? ""}
          disabled={!draft.rows.length}
          onChange={(e) => set({ primary: (e.target.value || null) as KitPlatform | null })}
          className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm disabled:opacity-60 sm:h-10"
        >
          {!draft.rows.length && <option value="">Add a platform first</option>}
          {draft.rows.map((r) => (
            <option key={r.platform} value={r.platform}>
              {kitPlatformLabel(r.platform)}
            </option>
          ))}
        </select>
        <p className="text-xs text-cl-ink-2">Your main account is shown first.</p>
      </div>
    </div>
  );
}

function RateFields({ draft, set, errors }: FieldProps) {
  const update = (i: number, patch: Partial<Draft["rates"][number]>) => set({ rates: draft.rates.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <div className="grid gap-3">
      {draft.rates.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-start gap-2">
          <FormField id={`kit-rate-${i}-label`} label="For" placeholder="Instagram post" maxLength={60} value={r.label} onChange={(e) => update(i, { label: e.target.value })} error={errors[`rates.${i}.label`]} />
          <FormField id={`kit-rate-${i}-price`} label="Price" placeholder="$250" maxLength={30} value={r.price} onChange={(e) => update(i, { price: e.target.value })} error={errors[`rates.${i}.price`]} />
          <Button type="button" variant="ghost" size="icon" className="mt-6 size-11 rounded-full sm:size-10" aria-label={`Remove rate ${i + 1}`} onClick={() => set({ rates: draft.rates.filter((_, j) => j !== i) })}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      {draft.rates.length < MAX_RATES && (
        <Button type="button" variant="outline" className="min-h-11 w-fit rounded-full px-4 sm:min-h-9" onClick={() => set({ rates: [...draft.rates, { label: "", price: "" }] })}>
          <Plus aria-hidden="true" />
          Add a rate
        </Button>
      )}
    </div>
  );
}

/** The intro: a deep, full-width card with the pitch on one side and a drawn kit on the other. */
function Hero({ onStart }: { onStart: () => void }) {
  return (
    <section
      className="grid overflow-hidden rounded-[1.25rem] text-white ed-md:min-h-[calc(100dvh-10rem)] ed-md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
      style={{ backgroundColor: "#0e3b46" }}
      aria-labelledby="kit-hero"
      data-testid="media-kit-hero"
    >
      <div className="grid content-center gap-4 p-8 sm:p-12">
        <h2 id="kit-hero" className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Show off your stats to brands
        </h2>
        <p className="max-w-md text-white/85">Make a media kit with your page numbers and your social reach, and send brands one link.</p>
        <p className="max-w-md text-sm text-white/75">Your social numbers are the ones you type in. Nothing is shared until you turn sharing on.</p>
        <Button onClick={onStart} className="min-h-11 w-fit rounded-full bg-white px-5 text-[#0e3b46] hover:bg-white/90">
          Get started
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
      <div aria-hidden="true" className="relative grid min-h-80 place-items-center bg-black/25 p-8">
        <div className="grid w-60 gap-4 rounded-[2.25rem] bg-white/90 px-5 py-7 text-[#1b2733] shadow-xl">
          <p className="text-sm font-semibold">Audience</p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-[#eef3f4] p-2">
              Followers
              <b className="block text-base">48.2K</b>
            </div>
            <div className="rounded-xl bg-[#eef3f4] p-2">
              Engagement
              <b className="block text-base">5.1%</b>
            </div>
          </div>
          <div className="mx-auto size-24 rounded-full border-[12px] border-[#0e3b46] border-r-[#58c5c2] border-b-[#a8e2df]" />
          <p className="text-sm font-semibold">Performance</p>
          <div className="grid gap-1 text-xs">
            {[72, 54, 31].map((w, i) => (
              <div key={w} className="h-4 rounded-full bg-[#0e3b46]" style={{ width: `${w}%`, opacity: 1 - i * 0.25 }} />
            ))}
          </div>
        </div>
        <div className="absolute top-12 right-6 hidden w-40 gap-1 rounded-2xl bg-white p-3 text-xs text-[#1b2733] shadow-lg sm:grid">
          <b>Top links</b>
          <span className="flex justify-between">
            Shop <span>412</span>
          </span>
          <span className="flex justify-between">
            Newsletter <span>286</span>
          </span>
        </div>
      </div>
    </section>
  );
}
