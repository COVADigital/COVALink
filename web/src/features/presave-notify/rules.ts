import type { Block } from "@/features/blocks/block";
import type { BlockConfig } from "@/features/blocks/definitions";
import { isReleased } from "@/features/blocks/presave";

/** Pure rules of a pre-save's Get Notified, shared by the page, the editor, the sign-up and the sender. */

export const NOTIFY_PATH = "/api/presave/notify";
export const UNSUBSCRIBE_PATH = "/api/presave/unsubscribe";

const DAY = 86_400_000;
/** How long after the release its email may still go out. */
export const LATE_DAYS = 7;
export const isTooLate = (config: { releaseAt: string }, now: number) => now >= Date.parse(config.releaseAt) + LATE_DAYS * DAY;

/** What the installation and the owner's account provide. */
export interface NotifySite {
  enabled: boolean;
  emailReady: boolean;
  visitorsKnown: boolean;
  ownerVerified: boolean;
  terms: boolean;
  privacy: boolean;
}

/** Why visitors can't ask for the release email. */
export type NotifyGap = "disabled" | "email" | "proxy" | "unverified" | "terms" | "privacy" | "address" | "released" | "hidden";

/** What the installation or the account lacks, if anything. */
export function siteGap(site: NotifySite): NotifyGap | null {
  if (!site.enabled) return "disabled";
  if (!site.emailReady) return "email";
  if (!site.visitorsKnown) return "proxy";
  if (!site.ownerVerified) return "unverified";
  if (!site.terms) return "terms";
  return site.privacy ? null : "privacy";
}

type Notify = Pick<BlockConfig<"presave">, "notifyAddress" | "releaseAt" | "hideAt">;

/** What the block lacks, if anything. `parentHideAt`: when its collection leaves the page. */
export function blockGap(config: Notify, parentHideAt: string | undefined, now: number): NotifyGap | null {
  if (!config.notifyAddress) return "address";
  if (isReleased(config, now)) return "released";
  // Off the page by the release, so the email would never go out.
  const release = Date.parse(config.releaseAt);
  return [config.hideAt, parentHideAt].some((at) => at && Date.parse(at) <= release) ? "hidden" : null;
}

/** When the collection a block sits in leaves the page. */
export function parentHideAt(block: Block, blocks: readonly Block[]): string | undefined {
  const { collection } = block.config as { collection?: string };
  const parent = collection ? blocks.find((b) => b.id === collection && b.type === "collection") : undefined;
  return (parent?.config as { hideAt?: string } | undefined)?.hideAt;
}

const GAPS: Record<NotifyGap, string> = {
  disabled: "release emails are turned off on this server.",
  email: "email isn't set up on this server.",
  proxy: "this server can't limit sign-ups per visitor yet.",
  unverified: "your account's email address isn't verified.",
  terms: "this site has no published Terms page.",
  privacy: "this site has no published Privacy page.",
  address: "add a postal address.",
  released: "the release is out.",
  hidden: "this block leaves the page before the release.",
};

export interface NoticeCounts {
  waiting: number;
  sent: number;
  failed: number;
  uncertain: number;
}

const people = (n: number) => (n === 1 ? "1 person is" : `${n} people are`);

/** The one line under the editor's switch, or null: what goes wrong first, then why visitors don't see the button. */
export function notifyNote(config: Notify & { notify: boolean }, counts: NoticeCounts | undefined, o: { site: NotifySite; dailyLimit: number; parentHideAt?: string; now: number }): string | null {
  const waiting = counts?.waiting ?? 0;
  if (waiting && isTooLate(config, o.now)) return `This date is more than ${LATE_DAYS} days ago, so ${people(waiting)} waiting for an email that won't be sent.`;
  const gap = config.notify && (siteGap(o.site) ?? blockGap(config, o.parentHideAt, o.now));
  if (gap) return `Visitors don't see the button: ${GAPS[gap]}`;
  if (waiting > o.dailyLimit * LATE_DAYS) return `${people(waiting)} waiting, more than this server can email in ${LATE_DAYS} days.`;
  return waiting ? `${people(waiting)} waiting. For a different release, add a new block.` : null;
}

/** Whether a pre-save takes sign-ups now, apart from what the installation and the owner's account provide. */
export const takesSignups = (block: Extract<Block, { type: "presave" }>, blocks: readonly Block[], now: number) =>
  Boolean(block.config.notify) && blockGap(block.config, parentHideAt(block, blocks), now) === null;
