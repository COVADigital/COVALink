"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChartLine, CircleAlert, CircleCheck, Dot, Eye, LayoutList, LoaderCircle, Lock, MoreHorizontal, PaintRoller, Pencil, RotateCw, ScanEye, Settings, Sparkles, SquareArrowOutUpRight, SquareUserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Tabs as TabsPrimitive } from "radix-ui";
import { createContext, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ContextType, type CSSProperties, type ReactNode } from "react";
import { useForm, useWatch, type FieldErrors } from "react-hook-form";
import { z } from "zod";
import { AppearanceEditor, useAppearance, type AppearanceInfo } from "@/components/editor/appearance-editor";
import { AudienceContext, audienceLive } from "@/components/editor/block-editors";
import { ContentPanel } from "@/components/editor/content/content-panel";
import type { ContentTab } from "@/components/editor/content/shop-tab";
import { PREVIEW_SIZES, PreviewSizeMenu, SIZE_OF_DEVICE, type PreviewSize } from "@/components/editor/content/preview-size";
import { SharePage } from "@/components/editor/content/share";
import type { BlockClicks, TargetClicks } from "@/features/analytics/service";
import { ViewAs, visitorLabel } from "@/components/editor/content/view-as";
import { editorStatus, NETWORK_ERROR, type EditorOp, type EditorOutcome, type EditorStatus } from "@/components/editor/editor-status";
import type { HeaderFields } from "@/components/editor/content/profile-summary";
import { DraftBar, DraftBarContext } from "@/components/editor/draft-bar";
import { EnhanceTakeover } from "@/components/editor/enhance/enhance-takeover";
import { newItems, readPage } from "@/components/editor/enhance/page-blocks";
import type { Changes } from "@/components/editor/enhance/tips";
import { HeaderPanel } from "@/components/editor/header/header-panel";
import { AccessSettings, AnalyticsSettings, CommunicationSettings, DiscoverabilitySettings } from "@/components/editor/settings-panel";
import { useMediaLibrary } from "@/components/editor/media-picker";
import { useBlockList } from "@/components/editor/use-block-list";
import { WorkspaceDrawer, type WorkspaceLink } from "@/components/editor/workspace-nav";
import { blocksFor } from "@/components/profile/blocks";
import type { Block } from "@/features/blocks/block";
import { previewFooter, type PreviewSite } from "@/components/profile/footer-preview";
import { PageGate } from "@/components/profile/page-gate";
import { ProfileView, type ProfileViewName, type ViewDocument } from "@/components/profile/profile-view";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import type { EditableBlockType } from "@/features/blocks/definitions";
import { MAX_BLOCKS, type BlockInput } from "@/features/blocks/input";
import type { Visitor } from "@/features/blocks/visibility";
import { publishAction, revertDraftAction, saveDraftAction, setPagePurposeAction, unpublishAction } from "@/features/profiles/actions";
import { DEFAULT_SHOP, type ProfileDocument, type ShopSettings } from "@/features/profiles/document";
import { aboutTextSchema, SUBJECTS, type Subject } from "@/features/profiles/discoverability";
import type { Followers } from "@/features/profiles/followers";
import { accessForm, accessFormSchema, accessOf, closedPage, type PageAccess } from "@/features/profiles/page-access";
import { suggestedBlocks, type Purpose } from "@/features/profiles/page-types";
import type { MediaLibrary } from "@/features/media/types";
import { shopInputSchema, type DraftPatchInput, type IncompleteDraft } from "@/features/profiles/draft-input";
import type { PresetId, ThemeConfig, ThemeInput } from "@/features/themes/schema";
import type { BlockListErrors } from "@/lib/errors";
import { guardedLink, navigateWithGuard, registerLeaveGuard, type ConfirmLeave } from "@/lib/navigation-guard";
import { isMediaUrl, parseImageSrc } from "@/lib/validation/media";

export const MetadataGuard = createContext<{ changed: (dirty: boolean) => void; registerReset: (reset: () => void) => () => void } | null>(null);

export interface EditorProfile {
  id: string;
  handle: string;
  verified: boolean;
  isPublished: boolean;
  everPublished: boolean;
  hasUnpublishedChanges: boolean;
  revision: number;
  draft: ProfileDocument;
  /** Stored draft blocks this version can't rewrite losslessly; saving is refused while > 0. */
  protectedBlocks: number;
  /** The unfinished draft saved last, opened in place of `draft`; it can't be published until it validates. */
  incomplete: IncompleteDraft | null;
  /** Whether the stored draft theme can be edited, is locked or is unreadable. */
  appearance: AppearanceInfo;
  /** What the page is for, as the owner answered. */
  purpose: Purpose;
  /** The owner's uploaded images, or null if they couldn't be loaded. */
  media: MediaLibrary | null;
  /** The site's address, for links the owner can share. */
  origin: string;
  /** Clicks per block, and how many days they are kept. */
  clicks: Record<string, BlockClicks>;
  /** Presses of a part of a block (a social icon by its position), by block id, and of the top bar's buttons. */
  targets: Record<string, Record<string, TargetClicks>>;
  topBar: Record<string, TargetClicks>;
  signups: Record<string, TargetClicks>;
  clickDays: number;
  /** Whether the server is told visitors' countries, so link rules can use them. */
  countryKnown: boolean;
  /** Whether the business card has its Save contact switch on. */
  cardSaves: boolean;
  /** The stored site facts the preview's footer row shares with the live page. */
  footerSite: PreviewSite;
}

// Mirrors the server contract (features/profiles/draft-input.ts) for inline errors.
const formSchema = z.object({
  displayName: z.string().trim().min(1, "Add a display name").max(60, "Use at most 60 characters"),
  bio: z.string().max(300, "Use at most 300 characters"),
  avatarUrl: z
    .string()
    .trim()
    .max(2048)
    .refine((v) => !v || parseImageSrc(v) !== null, "Use an https:// image address"),
  seoTitle: z.string().trim().max(70, "Use at most 70 characters"),
  seoDescription: z.string().trim().max(160, "Use at most 160 characters"),
  noindex: z.boolean(),
  showBranding: z.boolean(),
  subscribeButton: z.boolean(),
  aboutAccount: z.boolean(),
  about: aboutTextSchema,
  // An uploaded picture's address, or empty. Set only from the library.
  shareImage: z.string(),
  subject: z.enum(SUBJECTS),
  utmTags: z.boolean(),
  // The shop switches (no editor control yet); sent only once changed.
  shop: shopInputSchema,
  // The total and its date, or both empty. Set only by a dialog that has checked them.
  followers: z.string(),
  followersAsOf: z.string(),
  access: accessFormSchema,
});
type Values = z.infer<typeof formSchema>;

/** Form values of a stored draft, or of an unfinished one exactly as it was typed. */
function toValues({ header, seo, showBranding, subscribeButton, aboutAccount, about, shareImage, subject, utmTags, shop, followers, access }: Pick<IncompleteDraft, "header" | "seo" | "showBranding" | "subscribeButton" | "aboutAccount" | "about" | "shareImage" | "subject" | "utmTags" | "shop" | "followers"> & { access?: PageAccess | "unreadable" | null }, stored?: ProfileDocument["settings"]): Values {
  const total = followers === undefined ? stored?.followers : followers;
  return {
    displayName: header.displayName,
    bio: header.bio,
    avatarUrl: header.avatarUrl ?? "",
    seoTitle: seo.title ?? "",
    seoDescription: seo.description ?? "",
    noindex: seo.noindex,
    showBranding: showBranding ?? stored?.showBranding ?? true,
    subscribeButton: subscribeButton ?? stored?.subscribeButton ?? false,
    aboutAccount: aboutAccount ?? stored?.aboutAccount ?? true,
    about: about ?? stored?.about ?? "",
    // A kept `null` means the picture was taken away.
    shareImage: (shareImage === undefined ? stored?.shareImage : shareImage) ?? "",
    subject: subject ?? stored?.subject ?? "person",
    utmTags: utmTags ?? stored?.utmTags ?? false,
    shop: shop ?? stored?.shop ?? DEFAULT_SHOP,
    followers: total ? String(total.count) : "",
    followersAsOf: total?.asOf ?? "",
    // A kept `null` means it was turned off.
    access: accessForm(access === undefined ? stored?.access : access),
  };
}

/** The form as `useWatch` reports it: every field may be missing, a nested one too. */
type LiveValues = Omit<Partial<Values>, "shop" | "access"> & { shop?: Partial<ShopSettings> };

const followersOf = ({ followers, followersAsOf }: LiveValues): Followers | null => (followers && followersAsOf ? { count: Number(followers), asOf: followersAsOf } : null);

const headerOf = (doc: ProfileDocument) => ({ header: doc.header, seo: doc.settings.seo, showBranding: doc.settings.showBranding, subscribeButton: doc.settings.subscribeButton, aboutAccount: doc.settings.aboutAccount, about: doc.settings.about, shareImage: doc.settings.shareImage, subject: doc.settings.subject, utmTags: doc.settings.utmTags, shop: doc.settings.shop, followers: doc.settings.followers, access: doc.settings.access });

/**
 * `theme` is sent only when the appearance changed: an omitted theme keeps
 * the stored one exactly, so a content save never rewrites it.
 */
function toPatch(v: Values, extra: { blocks?: BlockInput[]; theme?: ThemeInput; replaceTheme?: PresetId; showBranding?: boolean; subscribeButton?: boolean; aboutAccount?: boolean; about?: string; shareImage?: string | null; subject?: Subject; utmTags?: boolean; shop?: ShopSettings; followers?: Followers | null; access?: PageAccess | null }): DraftPatchInput {
  return {
    header: { displayName: v.displayName, bio: v.bio, avatarUrl: v.avatarUrl || undefined },
    seo: { title: v.seoTitle || undefined, description: v.seoDescription || undefined, noindex: v.noindex },
    ...(extra.showBranding !== undefined ? { showBranding: extra.showBranding } : {}),
    ...(extra.subscribeButton !== undefined ? { subscribeButton: extra.subscribeButton } : {}),
    ...(extra.aboutAccount !== undefined ? { aboutAccount: extra.aboutAccount } : {}),
    ...(extra.about !== undefined ? { about: extra.about } : {}),
    ...(extra.shareImage !== undefined ? { shareImage: extra.shareImage } : {}),
    ...(extra.subject !== undefined ? { subject: extra.subject } : {}),
    ...(extra.utmTags !== undefined ? { utmTags: extra.utmTags } : {}),
    ...(extra.shop !== undefined ? { shop: extra.shop } : {}),
    ...(extra.followers !== undefined ? { followers: extra.followers } : {}),
    ...(extra.access !== undefined ? { access: extra.access } : {}),
    ...(extra.blocks ? { blocks: extra.blocks } : {}),
    ...(extra.theme ? { theme: extra.theme } : {}),
    ...(extra.replaceTheme ? { replaceTheme: extra.replaceTheme } : {}),
  };
}

/** Draft merged with the live form values, blocks and theme, rendered by the shared ProfileView. */
function previewDocument(base: ProfileDocument, v: LiveValues, blocks: Block[], theme: ThemeConfig): ViewDocument {
  return {
    ...base,
    settings: {
      ...base.settings,
      showBranding: v.showBranding ?? base.settings.showBranding,
      subscribeButton: v.subscribeButton ?? base.settings.subscribeButton,
      aboutAccount: v.aboutAccount ?? base.settings.aboutAccount,
      about: v.about?.trim(),
      shareImage: v.shareImage || undefined,
      subject: v.subject ?? base.settings.subject,
      seo: { title: v.seoTitle?.trim(), description: v.seoDescription?.trim(), noindex: v.noindex ?? base.settings.seo.noindex },
      shop: { ...base.settings.shop, ...v.shop },
      followers: followersOf(v) ?? undefined,
    },
    header: {
      displayName: v.displayName?.trim() || "Your name",
      bio: v.bio?.trim() ?? "",
      avatarUrl: (v.avatarUrl && parseImageSrc(v.avatarUrl)) || undefined,
    },
    blocks,
    theme,
  };
}

const noopSubscribe = () => () => {};

const HEADER_INVALID = "Some profile details need attention. Fix the highlighted fields, then try again.";
const BLOCKS_INVALID = "Some blocks need attention. Fix the highlighted fields, then try again.";
const APPEARANCE_INVALID = "Some appearance settings need attention. Fix the highlighted fields, then try again.";

const TABS = ["content", "header", "design", "settings"] as const;
type Tab = (typeof TABS)[number];
/** Below 75rem the editor and the preview take turns. */
type View = "edit" | "preview";


/** The header form is split over two sections; these fields are in Settings. */
const SETTINGS_FIELDS: (keyof Values)[] = ["seoTitle", "seoDescription", "noindex", "about", "shareImage", "subject", "utmTags", "access"];
/** What Cancel in the Header and Design sections puts back, with the theme. */
const HEADER_FIELDS = ["displayName", "bio", "avatarUrl"] as const;
const sectionOf = (errors: FieldErrors<Values>): Tab =>
  (Object.keys(errors) as (keyof Values)[]).some((k) => !SETTINGS_FIELDS.includes(k)) ? "header" : "settings";

const WIDE = "(min-width: 75rem)";
const onWideChange = (notify: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
/** The time the preview checks schedules against, in half-minute steps. 0 while rendering on the server. */
const TICK = 30_000;
const onTick = (notify: () => void) => {
  const timer = setInterval(notify, TICK);
  return () => clearInterval(timer);
};
const useNow = () => useSyncExternalStore(onTick, () => Math.floor(Date.now() / TICK) * TICK, () => 0);

/** The most the preview is magnified: the desktop phone, 390 px wide drawn at 307 px. */
const PHONE_SCALE = 0.7872;

/** Whether the sections are the vertical rail, so the arrow keys follow what is shown. */
const useWide = () => useSyncExternalStore(onWideChange, () => window.matchMedia(WIDE).matches, () => false);

export function ProfileEditor({
  profile,
  label,
  links,
  switcher,
  manage,
  audience,
  start,
}: {
  profile: EditorProfile;
  /** The owner's name for this profile (only they see it). */
  label: string;
  links: WorkspaceLink[];
  /** The active-profile switcher (from 45rem; phones go back to the list), or null with one profile. */
  switcher: ReactNode;
  /** Address, name and deletion forms, shown at the end of the Profile section. */
  manage: ReactNode;
  /** Whether the Subscribe block can work here (email, the operator setting) and who is asking. */
  audience: ContextType<typeof AudienceContext>;
  /** The section to open first. */
  start?: string;
}) {
  const [state, setState] = useState({
    revision: profile.revision,
    isPublished: profile.isPublished,
    everPublished: profile.everPublished,
    hasUnpublishedChanges: profile.hasUnpublishedChanges,
  });
  const [outcome, setOutcome] = useState<EditorOutcome>(null);
  // Why the content failed validation. Unlike the outcome, other operations (Unpublish) don't clear it:
  // only changed, reset or successfully saved content does, so Save and Publish stay blocked until then.
  const [invalidText, setInvalidText] = useState<string | null>(null);
  // Video and music covers the last save didn't get to; saving again fetches them, so Save stays on.
  const [coversPending, setCoversPending] = useState(0);
  const [op, setOp] = useState<EditorOp | null>(null);
  const [busy, startTransition] = useTransition();
  // An unfinished draft, as it was saved: it opens in place of the last valid draft, with its problems shown.
  const kept = profile.incomplete;
  // The saved draft has problems; set by a save that kept it, cleared once a draft that validates is stored.
  const [needsAttention, setNeedsAttention] = useState(kept !== null);
  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    getValues,
    setError,
    setFocus,
    trigger,
    formState: { errors, isDirty, dirtyFields, defaultValues },
  } = useForm<Values>({ resolver: zodResolver(formSchema), defaultValues: toValues(kept ?? headerOf(profile.draft), profile.draft.settings), shouldFocusError: false });
  const live = useWatch({ control });
  const showBranding = useWatch({ control, name: "showBranding" });
  const subscribeButton = useWatch({ control, name: "subscribeButton" });
  const aboutAccount = useWatch({ control, name: "aboutAccount" });
  const { about, shareImage, subject, utmTags } = live;
  const shop = useWatch({ control, name: "shop" });
  const access = useWatch({ control, name: "access" });
  const changeShop = (patch: Partial<ShopSettings>) => setValue("shop", { ...shop, ...patch }, { shouldDirty: true });
  // The settings beside SEO and the follower total are sent only once they were changed; otherwise the stored (or kept) ones stand.
  const settingsPatch = {
    ...(dirtyFields.showBranding ? { showBranding } : {}),
    ...(dirtyFields.subscribeButton ? { subscribeButton } : {}),
    ...(dirtyFields.aboutAccount ? { aboutAccount } : {}),
    ...(dirtyFields.about ? { about: about ?? "" } : {}),
    ...(dirtyFields.shareImage ? { shareImage: shareImage || null } : {}),
    ...(dirtyFields.subject ? { subject } : {}),
    ...(dirtyFields.utmTags ? { utmTags } : {}),
    ...(dirtyFields.shop ? { shop } : {}),
    ...(dirtyFields.followers || dirtyFields.followersAsOf ? { followers: followersOf(live) } : {}),
    ...(dirtyFields.access ? { access: accessOf(access) } : {}),
  };
  const blocks = useBlockList(
    profile.draft.blocks,
    // shortcut: a kept image block gets its preview size from the library, so it shows as unchosen if the library failed to load; store sizes with kept blocks if that matters.
    kept ? { blocks: kept.blocks, errors: kept.issues.blockErrors, sizes: profile.media?.assets } : undefined,
  );
  const appearance = useAppearance(profile.draft.theme, profile.appearance, kept ? { theme: kept.theme, errors: kept.issues.fieldErrors } : undefined);
  const media = useMediaLibrary(profile.media);

  // Reopening an unfinished draft shows its header problems as a submit would, so each clears as its field is corrected.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !kept) return;
    restored.current = true;
    const avatarError = kept.issues.fieldErrors?.avatarUrl?.[0];
    void handleSubmit(
      () => {},
      () => {},
    )().then(() => avatarError && setError("avatarUrl", { type: "server", message: avatarError }));
  }, [kept, handleSubmit, setError]);
  const avatar = live.avatarUrl ?? "";
  const avatarUploaded = isMediaUrl(avatar);
  // Uploaded images chosen here (saved or not) can't be deleted from the library.
  const selectedInEditor = [avatar, shareImage, appearance.theme?.background.imageUrl, appearance.theme?.header?.bannerUrl, appearance.theme?.header?.logoUrl, ...blocks.images].filter((u): u is string => isMediaUrl(u));
  const [metadataDirty, setMetadataDirty] = useState(false);
  const metadataReset = useRef<(() => void) | null>(null);
  const dirty = isDirty || blocks.dirty || appearance.dirty;
  const navigationDirty = dirty || metadataDirty;
  const [protectedBlocks, setProtectedBlocks] = useState(profile.protectedBlocks);
  const locked = protectedBlocks > 0;
  const themeUnreadable = appearance.info.status === "invalid";
  const [tab, setTab] = useState<Tab>(TABS.find((t) => t === start) ?? "content");
  const [view, setView] = useState<View>("edit");
  // Links or Shop in the Content section; the preview shows the matching part of the page.
  const [contentTab, setContentTab] = useState<ContentTab>("links");
  // The preview follows the Shop tab (and a product opened from it); everything else shows Home.
  const previewView: ProfileViewName = tab === "content" && contentTab === "shop" ? "shop" : "home";
  const [discardOpen, setDiscardOpen] = useState(false);
  const typing = useTyping();
  const wide = useWide();
  const now = useNow();
  // Who the preview is for ("View as"); null leaves link rules out.
  const [visitor, setVisitor] = useState<Visitor | null>(null);
  const [viewAsOpen, setViewAsOpen] = useState(false);
  // The Enhance takeover; "direct" skips its introduction.
  const [enhance, setEnhance] = useState<"intro" | "direct" | null>(null);
  const [purpose, setPurpose] = useState(profile.purpose);
  const savedPurpose = useRef(profile.purpose);
  const purposeTurn = useRef(0);
  // Enhance added or moved blocks, so focus goes to them instead of back to its button.
  const toBlocks = useRef(false);
  // Set when Enhance put tips into the draft; the next operation clears it.
  const [tipsApplied, setTipsApplied] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);
  // How large the preview lays the page out. View state only: nothing about the page changes.
  const [size, setSize] = useState<PreviewSize>("phone");
  // The width the preview has to draw in; 0 until measured (or while it is hidden).
  const stageRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setRoom(entry.contentRect.width);
    });
    observer.observe(stageRef.current!);
    return () => observer.disconnect();
  }, []);
  const { width: pageWidth, label: sizeLabel } = PREVIEW_SIZES[size];
  const scale = room ? Math.min(PHONE_SCALE, room / pageWidth) : PHONE_SCALE;
  // Below 75rem the phone preview flows with the page; the other sizes are a screen of their own.
  const framed = size !== "phone";

  // False during SSR/hydration, true once hydrated; browser tests wait for it before typing.
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);

  // Leaving with unsaved changes asks first. Pending holds the navigation to run if the person leaves anyway.
  const router = useRouter();
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const leaving = useRef(false);
  // The dialog has no trigger button, so focus goes back to whatever opened it (a link, the switcher).
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!navigationDirty) return;
    leaving.current = false;
    const confirm: ConfirmLeave = (proceed, origin) => {
      returnFocus.current = origin ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setPendingLeave(() => proceed);
    };
    const warn = (e: BeforeUnloadEvent) => {
      if (!leaving.current) e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      if (leaving.current) return;
      const link = guardedLink(e);
      if (!link) return;
      e.preventDefault();
      // Replaying the click keeps each link's own behavior (client-side or full navigation). A link in a
      // menu is gone once the menu closes, and a detached link can't navigate, so go to its address instead.
      confirm(() => (link.isConnected ? link.click() : router.push(link.pathname + link.search + link.hash)));
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", onClick, true);
    const unregister = registerLeaveGuard(confirm);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onClick, true);
      unregister();
    };
  }, [navigationDirty, router]);

  /** Adopts the blocks and appearance the server stored for a draft that validated. */
  function loadSaved(nextBlocks: typeof profile.draft.blocks | null, theme: ThemeConfig, info: AppearanceInfo) {
    if (nextBlocks) blocks.load(nextBlocks);
    appearance.load(theme, info);
  }

  /**
   * Drops the unsaved edits before navigating: Next.js keeps a page it leaves
   * mounted but hidden, so the edits would otherwise come back with it. What
   * was last saved stays, unfinished or not (the form, the block list and the
   * appearance each keep their own saved values).
   */
  function leaveWithoutSaving() {
    const proceed = pendingLeave;
    setPendingLeave(null);
    leaving.current = true;
    reset(undefined, { keepIsSubmitted: needsAttention });
    // The saved values of an unfinished draft still have their problems.
    if (needsAttention) void trigger();
    metadataReset.current?.();
    setMetadataDirty(false);
    blocks.revert();
    appearance.revert();
    setOutcome(null);
    setInvalidText(null);
    proceed?.();
  }

  // A "needs attention" outcome describes the content it checked; once that content changes, the top
  // bar goes back to describing the draft (inline field errors keep their own detail).
  const contentKey = JSON.stringify(live);
  const basis = useRef({ contentKey, items: blocks.items, theme: appearance.theme, halves: blocks.halfDates });
  useEffect(() => {
    const changed = basis.current.contentKey !== contentKey || basis.current.items !== blocks.items || basis.current.theme !== appearance.theme || basis.current.halves !== blocks.halfDates;
    basis.current = { contentKey, items: blocks.items, theme: appearance.theme, halves: blocks.halfDates };
    if (changed && (invalidText !== null || (outcome?.kind === "error" && outcome.reason === "invalid"))) {
      setInvalidText(null);
      setOutcome((o) => (o?.kind === "error" && o.reason === "invalid" ? null : o));
    }
  }, [contentKey, blocks.items, blocks.halfDates, appearance.theme, outcome, invalidText]);

  // Linked selection: mark the selected block in the preview and keep it in view there.
  // The shared renderer is untouched; its `.pp-block[data-block-id]` wrapper is the hook.
  useEffect(() => {
    const root = paneRef.current;
    if (!root) return;
    for (const el of root.querySelectorAll("[data-editor-selected]")) el.removeAttribute("data-editor-selected");
    root.removeAttribute("data-editor-focus");
    if (!blocks.selected || tab !== "content") return;
    const el = root.querySelector<HTMLElement>(`.pp-block[data-block-id="${CSS.escape(blocks.selected)}"]`);
    if (!el) return;
    el.setAttribute("data-editor-selected", "");
    // While one block's settings are open, the rest of the page steps back.
    if (blocks.open) root.setAttribute("data-editor-focus", "");
    const pane = paneRef.current;
    if (!pane || pane.scrollHeight <= pane.clientHeight) return;
    const p = pane.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // The desktop phone is drawn smaller than it's laid out; scrolling counts laid-out pixels.
    const scale = p.height / pane.offsetHeight;
    if (r.top < p.top + 16 || r.bottom > p.bottom - 16) pane.scrollTop += (r.top - p.top - p.height / 3) / scale;
  }, [blocks.selected, blocks.open, blocks.viewBlocks, tab, view, visitor, now, size, scale, previewView]);

  /** Shows a section of the editor (and the editor itself on small screens). */
  function show(next: Tab) {
    setTab(next);
    setView("edit");
  }

  // Each request for the Add dialog starts the Content section afresh with it open.
  const [addRequests, setAddRequests] = useState(0);
  /** Follows `?open=` once, then takes it out of the address, so a reload doesn't repeat it. */
  const followOpen = useEffectEvent(() => {
    const url = new URL(window.location.href);
    const open = url.searchParams.get("open");
    if (open === null) return;
    const section = open === "add" || open === "shop" || open === "shop-add" ? "content" : TABS.find((t) => t === open);
    if (section) show(section);
    // Both start from the list of links, whatever was left open here.
    if (open === "add" || open === "content") {
      setContentTab("links");
      blocks.close();
    }
    if (open === "add") setAddRequests((n) => n + 1);
    if (open === "purpose" && !locked) setEnhance("direct");
    // The Shop tab; with a product's id its settings open, and "shop-add" starts a new product.
    if (open === "shop" || open === "shop-add") {
      setContentTab("shop");
      const product = url.searchParams.get("block");
      if (open === "shop-add") blocks.add("product");
      else if (product) blocks.edit(product);
    }
    url.searchParams.delete("block");
    url.searchParams.delete("open");
    window.history.replaceState(null, "", url);
  });
  // The editor is kept while another page is shown, so a later visit comes with its old state:
  // this runs each time the page is shown again, and reads the address instead of `start`.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is browser-only state
  useEffect(() => followOpen(), [start]);

  /**
   * Clears the last outcome synchronously, then runs the async work in a
   * transition. A rejected call (offline, server unreachable) becomes a
   * visible failure instead of an unhandled error; nothing is lost locally.
   */
  function act(kind: EditorOp, work: () => Promise<void>) {
    setTipsApplied(false);
    setOutcome(null);
    setOp(kind);
    startTransition(async () => {
      try {
        await work();
      } catch {
        setOutcome({ kind: "error", op: kind, reason: "network", text: NETWORK_ERROR[kind] });
      }
    });
  }

  /** Shows the section that holds a theme field and focuses the field once it is visible. */
  function revealAppearanceField(path: string) {
    appearance.focusField(path);
    show(path.startsWith("header.") ? "header" : "design");
  }

  /** Shows the problems the server found on the fields they belong to, and the section holding them. */
  function showProblems(problems: { blockErrors?: BlockListErrors; fieldErrors?: Record<string, string[]> }, sent?: typeof blocks.items) {
    if (problems.blockErrors && sent) {
      blocks.applyServerErrors(problems.blockErrors, sent);
      show("content");
    }
    const avatarError = problems.fieldErrors?.avatarUrl?.[0];
    if (avatarError) {
      setError("avatarUrl", { type: "server", message: avatarError });
      show("header");
    }
    const shareError = problems.fieldErrors?.shareImage?.[0];
    if (shareError) {
      setError("shareImage", { type: "server", message: shareError });
      show("settings");
    }
    // Its message is on the settings themselves; a patch's other problems with it are the form's own.
    if (problems.fieldErrors?.access) show("settings");
    const themeErrors = Object.keys(problems.fieldErrors ?? {}).filter((k) => k.startsWith("theme."));
    if (themeErrors.length) {
      appearance.applyServerErrors(problems.fieldErrors ?? {});
      revealAppearanceField(themeErrors[0].slice("theme.".length));
    }
  }

  function fail(
    kind: EditorOp,
    result: { error: string; code?: string; blockErrors?: BlockListErrors; fieldErrors?: Record<string, string[]> },
    sent?: typeof blocks.items,
  ) {
    showProblems(result, sent);
    const reason = result.code === "CONFLICT" ? "conflict" : result.code === "VALIDATION" ? "invalid" : "other";
    setOutcome({ kind: "error", op: kind, reason, text: result.error });
    // A refused save is a failed save; only publishing is held back until the content changes.
    if (reason === "invalid" && kind !== "save") setInvalidText(result.error);
  }

  /** Content failed a client check when publishing: report it and keep Publish blocked until the content changes. */
  function markInvalid(kind: EditorOp, text: string) {
    setOutcome({ kind: "error", op: kind, reason: "invalid", text });
    setInvalidText(text);
  }

  /** A half-filled schedule date would be dropped without a word, so neither save nor publish goes ahead with one. */
  function halfDated(kind: EditorOp): boolean {
    if (!blocks.revealHalfDates()) return false;
    show("content");
    markInvalid(kind, BLOCKS_INVALID);
    return true;
  }

  /** What a save or publish says about covers still missing. */
  const coversText = (n: number, full = 0) =>
    (n ? ` ${n} ${n === 1 ? "cover is" : "covers are"} still to come. Save again to fetch ${n === 1 ? "it" : "them"}, up to 20 an hour.` : "") +
    (full ? ` Image storage is full, so ${full} ${full === 1 ? "cover was" : "covers were"} not added.` : "");

  /** Client-side block and appearance checks before any request; the server re-validates everything. */
  function ready(kind: EditorOp): boolean {
    if (blocks.revealProblems()) {
      show("content");
      markInvalid(kind, BLOCKS_INVALID);
      return false;
    }
    if (appearance.pending.size) {
      revealAppearanceField([...appearance.pending][0]);
      markInvalid(kind, APPEARANCE_INVALID);
      return false;
    }
    return true;
  }

  /** Header fields failed client validation: show them, then focus the first once its section is visible. */
  const headerInvalid = (kind: EditorOp) => (fieldErrors: FieldErrors<Values>) => {
    show(sectionOf(fieldErrors));
    markInvalid(kind, HEADER_INVALID);
    const first = Object.keys(fieldErrors)[0] as keyof Values | undefined;
    if (!first) return;
    // The image is chosen in a dialog, so its button stands for the field; the lock's fields aren't registered one by one.
    const stand = first === "avatarUrl" ? "#avatar-button" : first === "access" ? "#page-access [data-problem]" : null;
    requestAnimationFrame(() => (stand ? document.querySelector<HTMLElement>(stand)?.focus() : setFocus(first)));
  };

  /**
   * Saves the draft as it is. Content that wouldn't pass publishing is saved
   * too, as typed, and the server says what needs attention; only an
   * appearance field whose text isn't a value yet has nothing to save.
   */
  const saveWith = (values: Values, problemSection?: Tab) => {
    const [unfinished] = appearance.unfinished;
    if (unfinished) {
      revealAppearanceField(unfinished);
      return setOutcome({ kind: "error", op: "save", reason: "invalid", text: APPEARANCE_INVALID });
    }
    if (halfDated("save")) return;
    const sent = blocks.items;
    act("save", async () => {
      const patch = toPatch(values, { blocks: blocks.toInput(), theme: appearance.toInput(), ...settingsPatch });
      const result = await saveDraftAction(profile.id, { expectedRevision: state.revision, patch });
      if (!result.ok) return fail("save", result, sent);
      const { needsAttention: issues } = result.data;
      if (issues) {
        // Kept exactly as typed: nothing is reloaded, and the form's own problems stay on their fields.
        reset(values, { keepErrors: true, keepIsSubmitted: true });
        blocks.markSaved(sent);
        appearance.markSaved();
        showProblems(issues, sent);
        // Lead to the first problem as a refused publish would: the form field's section, else the block's own field.
        if (problemSection) show(problemSection);
        else blocks.revealProblems();
      } else {
        reset(values);
        loadSaved(result.data.blocks, result.data.theme, result.data.appearance);
      }
      setNeedsAttention(issues !== null);
      // What a refused publish reported is now what the saved draft's own state says (or is fixed).
      setInvalidText(null);
      media.refresh();
      setState((st) => ({ ...st, revision: result.data.revision, hasUnpublishedChanges: true }));
      const pending = result.data.coversPending ?? 0;
      setCoversPending(pending);
      setOutcome({
        kind: "success",
        op: "save",
        stays: Boolean(pending || result.data.coversFull),
        text: (issues || !state.isPublished ? "Draft saved." : "Draft saved. Publish to update your public page.") + coversText(pending, result.data.coversFull),
      });
    });
  };
  // Header fields that fail the form's checks are saved as typed, with their messages shown.
  const save = handleSubmit(
    (values) => saveWith(values),
    (fieldErrors) => saveWith(getValues(), sectionOf(fieldErrors)),
  );

  const publishWith = (values?: Values) => {
    if (halfDated("publish") || (values && !ready("publish"))) return;
    const sent = blocks.items;
    const patch = values ? toPatch(values, { blocks: blocks.toInput(), theme: appearance.toInput(), ...settingsPatch }) : undefined;
    act("publish", async () => {
      const result = await publishAction(profile.id, { expectedRevision: state.revision, ...(patch ? { patch } : {}) });
      if (!result.ok) return fail("publish", result, sent);
      if (values) reset(values);
      loadSaved(result.data.blocks, result.data.theme, result.data.appearance);
      media.refresh();
      setNeedsAttention(false);
      setState({ revision: result.data.revision, isPublished: true, everPublished: true, hasUnpublishedChanges: false });
      // A publish that sent nothing looked nothing up.
      const pending = patch ? (result.data.coversPending ?? 0) : coversPending;
      setCoversPending(pending);
      setOutcome({ kind: "success", op: "publish", stays: Boolean(pending || result.data.coversFull), text: "Published. Your public page is up to date." + coversText(pending, result.data.coversFull) });
    });
  };

  const publish = () => (dirty ? handleSubmit((values) => publishWith(values), headerInvalid("publish"))() : publishWith());

  const unpublish = () =>
    act("unpublish", async () => {
      const result = await unpublishAction(profile.id);
      if (!result.ok) return fail("unpublish", result);
      setState((st) => ({ ...st, isPublished: false }));
      setOutcome({ kind: "success", op: "unpublish", text: "Unpublished. Your public page is no longer available." });
    });

  const revert = () =>
    act("discard", async () => {
      const result = await revertDraftAction(profile.id, { expectedRevision: state.revision });
      if (!result.ok) return fail("discard", result);
      reset(toValues(headerOf(result.data.draft)));
      setCoversPending(0);
      loadSaved(result.data.draft.blocks, result.data.draft.theme, result.data.appearance);
      setInvalidText(null);
      setNeedsAttention(false);
      setProtectedBlocks(result.data.protectedBlocks);
      media.refresh();
      setState((st) => ({ ...st, revision: result.data.revision, hasUnpublishedChanges: false }));
      setOutcome({ kind: "success", op: "discard", text: "Draft changes discarded." });
    });

  /**
   * Confirmed replacement of a stored theme the editor can't carry.
   * Only offered without unsaved changes, so the header sent is the saved one.
   */
  const replaceAppearance = (presetId: PresetId) =>
    act("replace", async () => {
      const values = getValues();
      const result = await saveDraftAction(profile.id, { expectedRevision: state.revision, patch: toPatch(values, { replaceTheme: presetId }) });
      if (!result.ok) return fail("replace", result);
      // A replacement is all or nothing: the server never keeps one as an unfinished draft.
      if (result.data.needsAttention) return;
      loadSaved(null, result.data.theme, result.data.appearance);
      setNeedsAttention(false);
      media.refresh();
      setState((st) => ({ ...st, revision: result.data.revision, hasUnpublishedChanges: true }));
      setOutcome({ kind: "success", op: "replace", text: "Appearance replaced and draft saved." });
    });

  const st = editorStatus({
    pending: busy ? op : null,
    outcome,
    invalid: invalidText !== null,
    needsAttention,
    dirty,
    isPublished: state.isPublished,
    hasUnpublishedChanges: state.hasUnpublishedChanges,
    locked,
    themeUnreadable,
    coversPending,
  });
  const canDiscard = state.everPublished && (state.hasUnpublishedChanges || dirty);
  const controlsOff = busy || locked;
  const settingsIssues = SETTINGS_FIELDS.filter((k) => errors[k]).length;
  const headerIssues =
    Object.keys(errors).length -
    settingsIssues +
    new Set([...Object.keys(appearance.serverErrors).map((k) => k.slice("theme.".length)), ...appearance.unfinished].filter((k) => k.startsWith("header."))).size;
  const blockIssues = blocks.items.filter((i) => blocks.errorsFor(i).attention).length;
  const visitorsGet = audienceLive(audience);
  // A product that isn't on Home isn't "not shown" there.
  const notShown = blocks.viewBlocks.filter((b) => b.type !== "product" || b.config.onPage).length - blocksFor(blocks.viewBlocks, { now, visitor: visitor ?? undefined, subscribeLive: visitorsGet.subscribeLive, message: visitorsGet.messages }).length;
  const viewingAs = visitor && (["country", "platform", "device", "language"] as const).flatMap((on) => (visitor[on] ? [visitorLabel(on, visitor[on])] : [])).join(", ");
  const page = previewDocument(profile.draft, live, blocks.viewBlocks, appearance.previewTheme);
  // What visitors get before the page opens; the preview shows it only beside its settings.
  const pageAccess = access.unreadable ? "unreadable" : accessOf(access);
  const closed = pageAccess && closedPage(page, pageAccess);
  const share = { pageUrl: `${profile.origin}/${profile.handle}`, profileId: profile.id };
  // The profile header, edited in the Header section and from the top of Content.
  const header: HeaderFields = {
    displayName: live.displayName ?? "",
    bio: live.bio ?? "",
    avatarUrl: avatar,
    errors: { displayName: errors.displayName?.message, bio: errors.bio?.message, avatarUrl: errors.avatarUrl?.message },
    onChange: (field, value) => setValue(field, value, { shouldDirty: true, shouldValidate: true }),
    followers: followersOf(live),
    onFollowers: (next) => {
      setValue("followers", next ? String(next.count) : "", { shouldDirty: true });
      setValue("followersAsOf", next?.asOf ?? "", { shouldDirty: true });
    },
  };
  const lookDirty = appearance.dirty || appearance.unfinished.size > 0;
  // Enhance reads the links on the page as the editor holds them.
  const tipLinks = blocks.items.flatMap((i) =>
    i.type === "link" && i.visible && !i.archived
      ? [{ id: i.id, title: i.values.title ?? "", url: i.values.url ?? "", thumbnail: i.values.thumbnail ?? "", icon: i.values.icon ?? "", layout: i.values.layout ?? "", animation: i.values.animation ?? "" }]
      : [],
  );
  // Anything animated that the tips don't look at: every block but a link that is shown.
  const hiddenAnimated = blocks.items.some((i) => !(i.type === "link" && i.visible && !i.archived) && (i.values.animation || "none") !== "none");
  const next = useMemo(
    () => ({
      ...readPage(blocks.items),
      can: (type: EditableBlockType) => (type !== "subscribe" || audience.subscribeEnabled) && (type !== "message" || audience.messagesAllowed),
      room: MAX_BLOCKS - blocks.items.length,
    }),
    [blocks.items, audience.subscribeEnabled, audience.messagesAllowed],
  );
  /** Saves what the page is for at once: it isn't part of the draft. Returns the last saved answer when it couldn't be. */
  async function savePurpose(answer: Purpose): Promise<Purpose | null> {
    const turn = ++purposeTurn.current;
    setPurpose(answer);
    const saved = await setPagePurposeAction(profile.id, answer).then((r) => r.ok, () => false);
    if (saved) savedPurpose.current = answer;
    // Only the latest answer decides what is shown.
    if (saved || turn !== purposeTurn.current) return null;
    setPurpose(savedPurpose.current);
    return savedPurpose.current;
  }
  /** Puts the tips chosen in Enhance into the draft, as edits the owner can still change, undo or discard. */
  function applyTips(changes: Changes) {
    for (const [id, change] of Object.entries(changes.links)) {
      for (const [field, value] of Object.entries(change)) {
        if (value === undefined) continue;
        if (field === "animation") blocks.updateOnly(id, "animation", value);
        else blocks.update(id, field, value);
      }
    }
    if (changes.theme) appearance.replaceWith(changes.theme);
    if (changes.photo) setValue("avatarUrl", changes.photo, { shouldDirty: true, shouldValidate: true });
    if (changes.bio) setValue("bio", changes.bio, { shouldDirty: true, shouldValidate: true });
    if (changes.move || changes.add) {
      toBlocks.current = true;
      setContentTab("links");
      show("content");
      blocks.applyNext(changes.move, newItems(changes.add ?? []));
    }
    setTipsApplied(true);
  }
  /** Opens what a step of the strength checklist needs, outside Settings. */
  function openStep(step: "picture" | "bio" | "links") {
    if (step === "links") {
      show("content");
      setContentTab("links");
      blocks.close();
      return setAddRequests((n) => n + 1);
    }
    show("header");
    // Once the section is visible.
    requestAnimationFrame(() => document.getElementById(step === "bio" ? "bio" : "avatar-button")?.focus());
  }
  const draftBar = (
    <DraftBar
      dirty={lookDirty || dirtyFields.subscribeButton || dirtyFields.showBranding || dirtyFields.aboutAccount || HEADER_FIELDS.some((k) => dirtyFields[k])}
      canUndo={appearance.canUndo && !controlsOff}
      canRedo={appearance.canRedo && !controlsOff}
      canSave={st.canSave}
      busy={busy}
      onUndo={appearance.undo}
      onRedo={appearance.redo}
      onCancel={() => {
        appearance.revert();
        for (const k of HEADER_FIELDS) setValue(k, defaultValues?.[k] ?? "", { shouldDirty: true, shouldValidate: true });
        setValue("subscribeButton", defaultValues?.subscribeButton ?? false, { shouldDirty: true });
        setValue("showBranding", defaultValues?.showBranding ?? true, { shouldDirty: true });
        setValue("aboutAccount", defaultValues?.aboutAccount ?? true, { shouldDirty: true });
      }}
    />
  );
  const retry = outcome?.kind === "error" && (outcome.reason === "network" || outcome.reason === "other") ? outcome.op : null;

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => show(v as Tab)}
      orientation={wide ? "vertical" : "horizontal"}
      className="flex min-h-dvh min-w-0 flex-1 flex-col gap-0 ed-lg:h-dvh"
      data-hydrated={hydrated || undefined}
    >
      <header className="sticky top-0 z-30 border-b border-cl-line bg-cl-surface pt-[env(safe-area-inset-top)] ed-lg:border-b-0 ed-lg:bg-transparent">
        <div className="flex min-h-14 items-center gap-1 px-1.5 py-1.5 ed-md:gap-2 ed-md:px-4 ed-lg:min-h-16.5">
          <WorkspaceDrawer links={links} current="profiles" />
          <div className="flex min-w-0 flex-1 flex-col ed-md:flex-row ed-md:items-center ed-md:gap-5 ed-lg:gap-4 ed-lg:pl-2">
            <div className="min-w-0">
              {/* On desktop the pill in the middle of the bar shows the name. */}
              <h1 className="truncate text-base font-semibold tracking-tight ed-lg:sr-only">{label}</h1>
              <p className="truncate font-mono text-xs text-cl-ink-2 max-ed-md:hidden" data-testid="editor-handle">
                /{profile.handle}
              </p>
            </div>
            <StatusLine st={st} />
          </div>

          <SharePage profile={{ id: profile.id, handle: profile.handle, origin: profile.origin, isPublished: state.isPublished }} socials={blocks.items.flatMap((i) => (i.archived || !i.visible ? [] : (i.rows ?? []).filter((r) => !r.hidden)))} />

          {/* One set of controls: in the top bar from 45rem, a bottom action bar on phones. */}
          <div
            role="group"
            aria-label="Save and publish"
            className={[
              "flex items-center gap-2",
              "max-ed-md:fixed max-ed-md:inset-x-0 max-ed-md:bottom-0 max-ed-md:z-30 max-ed-md:border-t max-ed-md:border-cl-line max-ed-md:bg-cl-surface",
              "max-ed-md:px-3 max-ed-md:pt-2.5 max-ed-md:pb-[calc(0.625rem+env(safe-area-inset-bottom))]",
              // While the soft keyboard is likely open, the bar steps aside.
              typing ? "max-ed-md:hidden" : "",
            ].join(" ")}
          >
            <Button type="button" variant="outline" className="h-11 flex-[0.8] max-[23rem]:flex-none ed-md:hidden" onClick={() => setView(view === "edit" ? "preview" : "edit")}>
              {view === "edit" ? <Eye aria-hidden="true" /> : <Pencil aria-hidden="true" />}
              <span className="max-[23rem]:sr-only">{view === "edit" ? "Preview" : "Edit"}</span>
            </Button>
            <Button
              type="submit"
              form="header-form"
              variant="outline"
              className="h-10 max-ed-lg:h-11 max-ed-md:flex-1 ed-lg:rounded-full ed-lg:px-4"
              disabled={!st.canSave}
              aria-busy={st.key === "saving" || undefined}
            >
              {st.key === "saving" && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
              Save draft
            </Button>
            <Button
              type="button"
              className="h-10 max-ed-lg:h-11 max-ed-md:flex-1 ed-lg:rounded-full ed-lg:px-4"
              onClick={publish}
              disabled={!st.canPublish}
              aria-busy={st.key === "publishing" || undefined}
            >
              {st.key === "publishing" && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
              {st.publishLabel}
            </Button>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" id="profile-actions" className="size-11 ed-lg:size-10" aria-label="More profile actions">
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              {state.isPublished && (
                <DropdownMenuItem asChild className="min-h-11 ed-lg:min-h-9">
                  <a href={`/${profile.handle}`} target="_blank" rel="noopener">
                    <SquareArrowOutUpRight aria-hidden="true" />
                    View public page
                  </a>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild className="min-h-11 ed-lg:min-h-9">
                <Link href={`/dashboard/profiles/${profile.id}/analytics`}>
                  <ChartLine aria-hidden="true" />
                  Insights and QR code
                </Link>
              </DropdownMenuItem>
              {(state.isPublished || canDiscard) && <DropdownMenuSeparator />}
              {canDiscard && (
                <DropdownMenuItem className="min-h-11 ed-lg:min-h-9" disabled={busy} onSelect={() => setDiscardOpen(true)}>
                  Discard draft changes
                </DropdownMenuItem>
              )}
              {state.isPublished && (
                <DropdownMenuItem className="min-h-11 ed-lg:min-h-9" disabled={busy} onSelect={unpublish}>
                  Unpublish
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* The sections: a row under the bar, or the labelled rail down the left edge from 75rem. */}
        <div className="flex items-center gap-2 px-1.5 ed-md:px-4 ed-lg:contents">
          <div className="flex max-ed-md:w-full max-ed-md:overflow-x-auto max-ed-md:[scrollbar-width:none] ed-md:max-ed-lg:gap-1 ed-lg:fixed ed-lg:top-16.5 ed-lg:bottom-0 ed-lg:left-0 ed-lg:w-21.25 ed-lg:flex-col ed-lg:items-center ed-lg:justify-center ed-lg:gap-2.5">
          <TabsPrimitive.List aria-label="Editor sections" className="flex max-ed-md:flex-1 ed-md:max-ed-lg:gap-1 ed-lg:flex-col ed-lg:items-center ed-lg:gap-2.5">
            <SectionTab value="content" label="Content" Icon={LayoutList}>
              {blockIssues > 0 && <IssueCount n={blockIssues} />}
            </SectionTab>
            <SectionTab value="header" label="Header" Icon={SquareUserRound}>
              {headerIssues > 0 && <IssueCount n={headerIssues} />}
            </SectionTab>
            <SectionTab value="design" label="Design" Icon={PaintRoller}>
              {appearance.contrastBlocks && appearance.theme && (
                <span className="size-2 rounded-full bg-cl-warn ring-2 ring-cl-canvas" aria-label="needs attention" role="img" />
              )}
            </SectionTab>
            <SectionTab value="settings" label="Settings" Icon={Settings} className="ed-lg:absolute ed-lg:bottom-5">
              {settingsIssues > 0 && <IssueCount n={settingsIssues} />}
            </SectionTab>
          </TabsPrimitive.List>
          {/* Not a section: it opens the Enhance takeover over the editor. */}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label="Enhance"
            disabled={controlsOff}
            onClick={() => setEnhance("intro")}
            className="group/section relative flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 px-2.5 text-sm font-medium whitespace-nowrap text-cl-ink-2 outline-none hover:text-cl-ink focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50 ed-md:px-3 ed-lg:min-h-17 ed-lg:w-18 ed-lg:flex-col ed-lg:gap-1 ed-lg:rounded-cl-lg ed-lg:px-0 ed-lg:text-xs ed-lg:font-normal"
          >
            <span className="grid place-items-center ed-lg:size-11.5">
              <span className="grid place-items-center text-cl-accent ed-lg:size-10 ed-lg:rounded-full ed-lg:bg-cl-inset ed-lg:group-hover/section:bg-cl-line">
                <Sparkles className="size-4.5" aria-hidden="true" />
              </span>
            </span>
            <span aria-hidden="true" className="max-ed-md:sr-only">Enhance</span>
          </button>
          </div>
          <div className="ml-auto hidden py-1 ed-md:block ed-lg:absolute ed-lg:top-[calc(env(safe-area-inset-top)+0.8125rem)] ed-lg:left-1/2 ed-lg:ml-0 ed-lg:-translate-x-1/2 ed-lg:py-0">
            {switcher}
          </div>
          <div role="group" aria-label="View" className="hidden gap-0.5 rounded-cl-md bg-cl-inset p-0.5 ed-md:max-ed-lg:flex">
            {(["edit", "preview"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className="min-h-11 rounded-cl-sm px-4 text-sm font-medium text-cl-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent aria-pressed:bg-cl-surface aria-pressed:font-semibold aria-pressed:text-cl-ink aria-pressed:shadow-[0_0_0_1px_var(--cl-line-strong)]"
              >
                {v === "edit" ? "Edit" : "Preview"}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="flex-1 ed-lg:ml-21.25 ed-lg:grid ed-lg:min-h-0 ed-lg:grid-cols-[clamp(35.5rem,43.2vw,44rem)_minmax(0,1fr)]">
        <div className="min-w-0 ed-lg:mt-3.5 ed-lg:flex ed-lg:min-h-0 ed-lg:flex-col ed-lg:overflow-hidden ed-lg:rounded-t-3xl ed-lg:border ed-lg:border-b-0 ed-lg:border-cl-line ed-lg:bg-cl-surface ed-lg:shadow-[0_2px_12px_rgb(0_0_0/0.04)]">
          {/* One message area for both views: above the editor, and above the preview below 75rem. */}
          <div className="px-3 ed-md:px-6 ed-lg:px-7.25">
            <div className="mx-auto grid max-w-176 gap-4 has-[>:not(.sr-only)]:pt-4 ed-md:has-[>:not(.sr-only)]:pt-5">
              <Messages
                st={st}
                outcome={outcome}
                invalidText={invalidText}
                needsAttention={needsAttention}
                locked={locked}
                protectedBlocks={protectedBlocks}
                everPublished={state.everPublished}
                themeUnreadable={themeUnreadable}
                onOpenDesign={() => show("design")}
                onRetry={retry === "save" ? () => save() : retry === "publish" ? publish : null}
              />
              {tipsApplied && dirty && (
                <p role="status" className="flex items-start gap-2.5 rounded-2xl bg-cl-inset px-4 py-3 text-sm" data-testid="tips-applied">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-cl-accent" aria-hidden="true" />
                  Tips added to your draft. Save the draft to keep them, or publish to put them on your page.
                </p>
              )}
            </div>
          </div>
          <SuccessMessage outcome={outcome} dirty={dirty} beside={Boolean(blocks.undo)} />
          <div
            className={`relative min-w-0 scroll-pt-18 scroll-pb-6 px-3 pb-4 max-ed-md:pb-28 ed-md:px-6 ed-md:pb-5 ed-lg:min-h-0 ed-lg:flex-1 ed-lg:overflow-y-auto ed-lg:px-7.25 ed-lg:[scrollbar-gutter:stable] ed-lg:[scrollbar-width:thin] ${view === "preview" ? "max-ed-lg:hidden" : ""}`}
          >
            <div className="mx-auto grid max-w-176">
              {/* All sections stay mounted (Save submits #header-form); the inactive ones are hidden. */}
              <TabsContent value="header" forceMount className={sectionContent}>
                <SectionHeading title="Header">{draftBar}</SectionHeading>
              <form id="header-form" onSubmit={save} noValidate>
                <fieldset disabled={busy} className="grid min-w-0 gap-5">
                  <AudienceContext value={audience}>
                    <HeaderPanel
                      fields={header}
                      inputs={{ displayName: register("displayName"), bio: register("bio") }}
                      list={appearance}
                      media={{ library: media, selectedInEditor }}
                      disabled={controlsOff}
                      page={page}
                      now={now}
                      subscribeButton={subscribeButton}
                      onSubscribeButton={(v) => setValue("subscribeButton", v, { shouldDirty: true })}
                      topBar={profile.topBar}
                    />
                  </AudienceContext>
                </fieldset>
              </form>
            </TabsContent>

            <TabsContent value="content" forceMount className={sectionContent}>
              <AudienceContext value={audience}>
                <ContentPanel
                  key={addRequests}
                  list={blocks}
                  disabled={controlsOff}
                  media={{ library: media, selectedInEditor }}
                  profile={{ ...profile, isPublished: state.isPublished }}
                  header={header}
                  branding={showBranding}
                  onBranding={(v) => setValue("showBranding", v, { shouldDirty: true })}
                  suggested={suggestedBlocks(purpose, next.can)}
                  startAdding={addRequests > 0}
                  tab={contentTab}
                  onTab={setContentTab}
                  shop={shop}
                  onShop={changeShop}
                />
              </AudienceContext>
            </TabsContent>

            <TabsContent value="design" forceMount className={`${sectionContent} pt-4 ed-md:pt-5`}>
              <DraftBarContext value={draftBar}>
                <AppearanceEditor
                  list={appearance}
                  disabled={controlsOff}
                  canReplace={!dirty}
                  onReplace={replaceAppearance}
                  media={media}
                  selectedInEditor={selectedInEditor}
                  showBranding={showBranding}
                  onShowBranding={(v) => setValue("showBranding", v, { shouldDirty: true })}
                  aboutAccount={aboutAccount}
                  onAboutAccount={(v) => setValue("aboutAccount", v, { shouldDirty: true })}
                  avatarUploaded={avatarUploaded}
                />
              </DraftBarContext>
            </TabsContent>

            <TabsContent value="settings" forceMount className={sectionContent}>
              <SectionHeading title="Settings" />
              <fieldset disabled={busy} className="grid min-w-0 gap-5">
                <AnalyticsSettings utmTags={utmTags ?? false} onUtmTags={(v) => setValue("utmTags", v, { shouldDirty: true })} />
                <AudienceContext value={audience}>
                  <CommunicationSettings subscribeButton={subscribeButton} onSubscribeButton={(v) => setValue("subscribeButton", v, { shouldDirty: true })} />
                </AudienceContext>
                <AccessSettings
                  value={access}
                  errors={{ secret: errors.access?.secret?.message, message: errors.access?.message?.message }}
                  onChange={(next) => setValue("access", { ...access, ...next, unreadable: false }, { shouldDirty: true, shouldValidate: Boolean(errors.access) })}
                />
                <DiscoverabilitySettings
                  closed={closed !== null}
                  page={page}
                  now={now}
                  address={{ origin: profile.origin, handle: profile.handle, siteName: profile.footerSite.siteName }}
                  inputs={{ title: register("seoTitle"), description: register("seoDescription"), about: register("about") }}
                  errors={{ title: errors.seoTitle?.message, description: errors.seoDescription?.message, about: errors.about?.message, shareImage: errors.shareImage?.message }}
                  onHidden={(v) => setValue("noindex", v, { shouldDirty: true })}
                  onShowAbout={(v) => setValue("aboutAccount", v, { shouldDirty: true })}
                  onSubject={(v) => setValue("subject", v, { shouldDirty: true })}
                  onShareImage={(v) => setValue("shareImage", v, { shouldDirty: true, shouldValidate: true })}
                  list={blocks}
                  media={{ library: media, selectedInEditor }}
                  disabled={controlsOff}
                  onStep={openStep}
                />
              </fieldset>
              <MetadataGuard.Provider value={{ changed: setMetadataDirty, registerReset: (reset) => { metadataReset.current = reset; return () => { metadataReset.current = null; }; } }}>{manage}</MetadataGuard.Provider>
            </TabsContent>
            </div>
          </div>
        </div>

        <aside
          aria-labelledby="preview-heading"
          className={`min-w-0 max-ed-lg:bg-cl-inset max-ed-lg:px-3 max-ed-lg:pb-6 max-ed-md:pb-28 ed-lg:flex ed-lg:min-h-0 ed-lg:flex-col ed-lg:items-center ed-lg:justify-center ed-lg:pb-3 ${view === "edit" ? "max-ed-lg:hidden" : ""}`}
        >
          <div className="flex min-h-12 items-center gap-2 max-ed-lg:px-1 ed-lg:order-2 ed-lg:min-h-10">
            <h2 id="preview-heading" className="text-sm font-semibold ed-lg:sr-only">
              Preview
            </h2>
            <span className="min-w-0 text-sm text-cl-ink-2 ed-lg:truncate ed-lg:text-xs">
              Draft
              {/* "Viewing as" already names a size chosen as the visitor's device. */}
              {framed && !(visitor?.device && SIZE_OF_DEVICE[visitor.device as keyof typeof SIZE_OF_DEVICE] === size) && ` · ${sizeLabel}`}
              {notShown > 0 && ` · ${notShown} ${notShown === 1 ? "block" : "blocks"} not shown`}
              {viewingAs && ` · Viewing as ${viewingAs}`}
            </span>
            <PreviewSizeMenu size={size} onChange={setSize} className={`${previewAction} ml-auto size-11 shrink-0 ed-lg:hidden`} />
            <Button type="button" variant="ghost" className="h-11 ed-lg:hidden" onClick={() => setViewAsOpen(true)}>
              <ScanEye aria-hidden="true" />
              View as
            </Button>
          </div>
          {/* The page is laid out at the chosen size and drawn smaller, so text wraps as it does on that screen. */}
          <div ref={stageRef} className={`w-full min-w-0 ${framed ? "ed-lg:pr-20 ed-lg:pl-4" : ""}`}>
          <div
            className={`relative mx-auto ed-lg:h-[min(41.4375rem,calc(100dvh-8.5rem))] ed-lg:w-(--preview-box) ${framed ? "h-[min(41rem,70dvh)] w-(--preview-box)" : ""}`}
            style={{ "--preview-box": `${pageWidth * scale}px`, "--preview-width": `${pageWidth}px`, "--preview-scale": scale } as CSSProperties}
          >
            {/* Before the page, so the keyboard reaches it without passing every link. */}
            <div className="absolute top-1/2 left-full ml-6 hidden -translate-y-1/2 rounded-full bg-cl-inset ed-lg:grid">
              <PreviewSizeMenu size={size} onChange={setSize} className={previewAction} />
              <button type="button" aria-label="View as a certain visitor" title="View as…" data-on={visitor ? "" : undefined} className={previewAction} onClick={() => setViewAsOpen(true)}>
                <ScanEye className="size-4" aria-hidden="true" />
              </button>
              {state.isPublished && (
                <a href={`/${profile.handle}`} target="_blank" rel="noopener" aria-label="Open public page in a new tab" title="Open public page" className={previewAction}>
                  <SquareArrowOutUpRight className="size-4" aria-hidden="true" />
                </a>
              )}
            </div>
            <div
              data-testid="preview-frame"
              className={`overflow-clip has-[>:focus-visible]:outline-2 has-[>:focus-visible]:outline-offset-8 has-[>:focus-visible]:outline-cl-accent ed-lg:h-full ed-lg:shadow-[0_8px_32px_rgb(0_0_0/0.08)] ${
                size === "computer"
                  ? "h-full rounded-lg ring-1 ring-cl-line-strong"
                  : size === "tablet"
                    ? "h-full rounded-[1.75rem] ring-[5px] ring-cl-line-strong"
                    : "mx-auto max-w-sm rounded-3xl ring-1 ring-cl-line ed-lg:max-w-none ed-lg:rounded-[2.25rem] ed-lg:ring-[5px] ed-lg:ring-cl-line-strong"
              }`}
            >
              <div
                ref={paneRef}
                data-testid="profile-preview"
                role="region"
                aria-label="Page preview"
                // It scrolls without a visible bar, so the keyboard must be able to reach it.
                tabIndex={wide || framed ? 0 : undefined}
                className={`outline-none ed-lg:h-[calc(100%/var(--preview-scale))] ed-lg:w-(--preview-width) ed-lg:origin-top-left ed-lg:scale-(--preview-scale) ed-lg:overflow-y-auto ed-lg:[scrollbar-width:none] ${
                  framed ? "h-[calc(100%/var(--preview-scale))] w-(--preview-width) origin-top-left scale-(--preview-scale) overflow-y-auto [scrollbar-width:none]" : ""
                }`}
              >
                {closed && tab === "settings" ? (
                  <PageGate page={closed} mode="preview" profileId={profile.id} footer={previewFooter(page, false, now, profile.footerSite)} />
                ) : (
                <ProfileView
                  document={page}
                  verified={profile.verified}
                  mode="preview"
                  site={profile.footerSite}
                  {...visitorsGet}
                  share={share}
                  now={now}
                  visitor={visitor ?? undefined}
                  view={previewView}
                  onView={(next) => {
                    setTab("content");
                    setContentTab(next === "shop" ? "shop" : "links");
                    if (blocks.open) blocks.close();
                  }}
                />
                )}
              </div>
            </div>
            {viewAsOpen && (
              <ViewAs
                visitor={visitor}
                countryKnown={profile.countryKnown}
                onApply={(next) => {
                  setVisitor(next);
                  // Only a newly chosen device: a size picked since then stays.
                  if (next?.device && next.device !== visitor?.device) setSize(SIZE_OF_DEVICE[next.device as keyof typeof SIZE_OF_DEVICE]);
                }}
                onClose={() => setViewAsOpen(false)}
              />
            )}
          </div>
          </div>
        </aside>
      </main>

      <EnhanceTakeover
        open={enhance !== null}
        direct={enhance === "direct"}
        onClose={() => setEnhance(null)}
        onClosed={(e) => {
          if (!toBlocks.current) return;
          toBlocks.current = false;
          e.preventDefault();
          blocks.settleFocus();
        }}
        next={next}
        purpose={purpose}
        onPurpose={savePurpose}
        input={{ links: tipLinks, hiddenAnimated, clicks: profile.clicks, theme: appearance.theme, photo: avatarUploaded ? avatar : null, bio: live.bio ?? "" }}
        page={page}
        media={{ library: media, selectedInEditor }}
        services={{ ...visitorsGet, share }}
        verified={profile.verified}
        now={now}
        onApply={applyTips}
      />

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            document.getElementById("profile-actions")?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Discard draft changes?</AlertDialogTitle>
            <AlertDialogDescription>Your draft goes back to what is currently published. This can&apos;t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={revert}>Discard changes</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingLeave !== null} onOpenChange={(open) => !open && setPendingLeave(null)}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>You have unsaved changes in this profile. If you leave now, they&apos;re lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={leaveWithoutSaving}>Leave without saving</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  );
}

/**
 * True while a soft keyboard is open: a text field has focus and the visual
 * viewport has shrunk. A hardware keyboard (or none) never hides the action bar.
 */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const isText = (el: Element | null) =>
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "file", "range", "color"].includes(el.type));
    const check = () => setTyping(isText(document.activeElement) && vv.height < window.innerHeight * 0.8);
    // focusout fires before the next element is focused; check once focus has settled.
    const later = () => requestAnimationFrame(check);
    vv.addEventListener("resize", check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", later);
    return () => {
      vv.removeEventListener("resize", check);
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", later);
    };
  }, []);
  return typing;
}

const sectionContent = "grid gap-5 data-[state=inactive]:hidden";
/** One of the round buttons beside the desktop phone. */
const previewAction =
  "grid size-10 place-items-center rounded-full text-cl-ink outline-none hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent data-on:bg-cl-ink data-on:text-cl-surface";

/** A section's title. On desktop it stays at the top of the panel while the content scrolls under it. */
function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-15.5 items-center bg-cl-surface max-ed-lg:min-h-11 max-ed-lg:bg-transparent ed-lg:sticky ed-lg:top-0 ed-lg:z-10">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

/** One editor section: a text tab below 75rem, an icon over its name in the desktop rail. */
function SectionTab({ value, label, Icon, className = "", children }: { value: Tab; label: string; Icon: LucideIcon; className?: string; children?: ReactNode }) {
  return (
    <TabsPrimitive.Trigger
      value={value}
      className={`group/section relative flex min-h-11 items-center justify-center gap-1.5 border-b-2 border-transparent px-1.5 text-sm font-medium whitespace-nowrap text-cl-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset data-active:border-cl-ink data-active:font-semibold data-active:text-cl-ink max-ed-md:flex-1 ed-md:px-3 ed-lg:min-h-17 ed-lg:w-18 ed-lg:flex-col ed-lg:gap-1 ed-lg:rounded-cl-lg ed-lg:border-0 ed-lg:px-0 ed-lg:text-xs ed-lg:font-normal ed-lg:data-active:font-medium ${className}`}
    >
      <span className="hidden size-11.5 place-items-center ed-lg:grid">
        <span className="grid size-10 place-items-center rounded-full bg-cl-inset text-cl-ink group-hover/section:bg-cl-line group-data-active/section:group-hover/section:bg-cl-ink group-data-active/section:size-11.5 group-data-active/section:border-2 group-data-active/section:border-cl-ink group-data-active/section:bg-cl-ink group-data-active/section:text-cl-surface group-data-active/section:inset-ring-2 group-data-active/section:inset-ring-cl-canvas">
          <Icon className="size-4.5" aria-hidden="true" />
        </span>
      </span>
      {label}
      {children && <span className="flex items-center ed-lg:absolute ed-lg:top-0 ed-lg:right-2 ed-lg:rounded-cl-sm ed-lg:bg-cl-surface">{children}</span>}
    </TabsPrimitive.Trigger>
  );
}

function IssueCount({ n }: { n: number }) {
  return (
    <span className="rounded-cl-sm border border-cl-danger px-1 text-xs leading-4 font-semibold text-cl-danger">
      {n}
      <span className="sr-only"> {n === 1 ? "problem" : "problems"} to fix</span>
    </span>
  );
}

const TONE = { neutral: "text-cl-ink-2", ok: "text-cl-ok", warn: "text-cl-warn", bad: "text-cl-danger" } as const;

/** Top-bar state: an icon and words, never colour alone. Announcements come from the message area. */
function StatusLine({ st }: { st: EditorStatus }) {
  const icon = {
    spinner: <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />,
    check: <CircleCheck className="size-3.5" aria-hidden="true" />,
    dot: <Dot className="-mx-1 size-5" aria-hidden="true" />,
    alert: <CircleAlert className="size-3.5" aria-hidden="true" />,
    lock: <Lock className="size-3.5" aria-hidden="true" />,
  }[st.icon];
  return (
    <p className={`flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${TONE[st.tone]}`} data-testid="profile-status" data-state={st.key}>
      {icon}
      <span data-testid={st.key === "unsaved" ? "unsaved-indicator" : undefined}>{st.label}</span>
    </p>
  );
}

const banner = "grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2 rounded-cl-md border px-4 py-3 text-sm";

/** The message area: what happened, why, and the way forward. */
function Messages({
  st,
  outcome,
  invalidText,
  needsAttention,
  locked,
  protectedBlocks,
  everPublished,
  themeUnreadable,
  onOpenDesign,
  onRetry,
}: {
  st: EditorStatus;
  outcome: EditorOutcome;
  invalidText: string | null;
  needsAttention: boolean;
  locked: boolean;
  protectedBlocks: number;
  everPublished: boolean;
  themeUnreadable: boolean;
  onOpenDesign: () => void;
  onRetry: (() => void) | null;
}) {
  // A later operation's feedback replaces the outcome, but unresolved validation problems stay reported.
  const error = outcome?.kind === "error" ? outcome : invalidText ? ({ op: "publish", reason: "invalid", text: invalidText } as const) : null;
  // Validation feedback names what didn't happen, so a failed save never reads like a blocked publish.
  const refused = error?.reason !== "invalid" ? null : error.op === "publish" ? "Not published. " : error.op === "save" ? "Not saved. " : null;
  return (
    <>
      {locked && (
        <div role="note" className={`${banner} border-cl-warn/40 bg-cl-warn-wash`} data-testid="protected-blocks">
          <Lock className="mt-0.5 size-4 text-cl-warn" aria-hidden="true" />
          <p>
            This draft contains {protectedBlocks === 1 ? "a block" : `${protectedBlocks} blocks`} that this version of COVALink can&apos;t
            edit without losing data. To protect {protectedBlocks === 1 ? "it" : "them"}, saving and publishing are turned off.
            {everPublished && " Discarding draft changes restores your published version."}
          </p>
        </div>
      )}
      {themeUnreadable && (
        <div role="note" className={`${banner} border-cl-warn/40 bg-cl-warn-wash`} data-testid="publish-blocked">
          <Lock className="mt-0.5 size-4 text-cl-warn" aria-hidden="true" />
          <p>
            <strong className="font-semibold">Publishing is turned off</strong> until you replace the saved appearance in Design. Your content
            can still be edited and saved, and your public page is unchanged.
          </p>
          <div className="col-start-2">
            <Button type="button" variant="outline" className="h-10 max-ed-lg:h-11" onClick={onOpenDesign}>
              Open Design
            </Button>
          </div>
        </div>
      )}

      {needsAttention && (
        <div role="note" className={`${banner} border-cl-warn/40 bg-cl-warn-wash`} data-testid="draft-needs-attention">
          <CircleAlert className="mt-0.5 size-4 text-cl-warn" aria-hidden="true" />
          <p>
            <strong className="font-semibold">Your draft is saved, but it can&apos;t be published yet.</strong> Fix the highlighted problems,
            then publish. Visitors never see an unfinished draft.
          </p>
        </div>
      )}

      {/* Always rendered so screen readers announce changes to the live region. */}
      <div role="alert" aria-live="assertive" className={error ? `${banner} border-cl-danger/40 bg-cl-danger-wash` : "sr-only"}>
        {error && (
          <>
            <CircleAlert className="mt-0.5 size-4 text-cl-danger" aria-hidden="true" />
            <p>
              {st.key === "conflict" && <strong className="font-semibold">Someone or something changed this profile after you opened it. </strong>}
              {refused && <strong className="font-semibold">{refused}</strong>}
              {error.text}
              {error.op === "unpublish" && " Check the public page before retrying Unpublish from More profile actions."}
              {error.op === "discard" && " Your local edits are still here. Retry Discard draft changes from More profile actions."}
              {error.op === "replace" && " Your local edits are still here. Open Design and retry replacing the appearance."}
            </p>
            {(st.key === "conflict" || onRetry) && (
              <div className="col-start-2 flex flex-wrap gap-2">
                {st.key === "conflict" ? (
                  <Button type="button" className="h-10 max-ed-lg:h-11" onClick={() => navigateWithGuard(() => window.location.reload())}>
                    <RotateCw aria-hidden="true" />
                    Reload latest version
                  </Button>
                ) : (
                  onRetry && (
                    <Button type="button" variant="outline" className="h-10 max-ed-lg:h-11" onClick={onRetry}>
                      <RotateCw aria-hidden="true" />
                      Try again
                    </Button>
                  )
                )}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

const SUCCESS_MS = 6_000;

/**
 * What just went well. It floats where the undo offer does and takes no clicks, so nothing moves and nothing is blocked
 * when it comes and goes. After a moment it is only hidden from sight; the top bar keeps showing the state.
 */
function SuccessMessage({ outcome, dirty, beside }: { outcome: EditorOutcome; dirty: boolean; /** The undo offer is there too. */ beside: boolean }) {
  const [faded, setFaded] = useState<EditorOutcome>(null);
  // It describes the last action; once there are new edits, "Unsaved changes" is the state.
  const text = outcome?.kind === "success" && (!dirty || outcome.op === "unpublish") ? outcome.text : "";
  const stays = outcome?.kind === "success" && outcome.stays;
  useEffect(() => {
    if (!text || stays) return;
    const timer = setTimeout(() => setFaded(outcome), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [outcome, text, stays]);
  const place = beside ? "top-18 max-ed-lg:bottom-[calc(env(safe-area-inset-bottom)+9rem)]" : "top-3 max-ed-lg:bottom-[calc(env(safe-area-inset-bottom)+5rem)]";
  return (
    <p
      // Always rendered, so screen readers announce what appears in it.
      role="status"
      aria-live="polite"
      className={
        text && faded !== outcome
          ? `pointer-events-none fixed left-1/2 z-40 w-max max-w-[min(36rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-cl-md border border-cl-ok/40 bg-cl-ok-wash px-4 py-3 text-sm font-medium shadow-[0_8px_32px_rgb(0_0_0/0.16)] max-ed-lg:top-auto motion-safe:animate-in motion-safe:fade-in-0 ${place}`
          : "sr-only"
      }
      data-testid="editor-status"
    >
      {text}
    </p>
  );
}
