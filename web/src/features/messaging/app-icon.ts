import "server-only";
import sharp from "sharp";
import { z } from "zod";
import { mediaKeyFromUrl } from "@/features/media/layout.mjs";
import { mediaStorage } from "@/features/media/storage";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { logger } from "@/lib/logger";

/** Sizes of the saved chat's icon: Apple's home screen, and the two every install needs. */
export const ICON_SIZES = [180, 192, 512] as const;

// COVALink's accent with a white speech bubble (lucide's message-circle), inside the middle 80% that round masks keep.
const DEFAULT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#1c6870"/><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" transform="translate(6 6) scale(0.5)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// shortcut: per process and first in, first out; enough for one server, a shared cache when there are several.
const made = new Map<string, Promise<{ png: Buffer; fallback: boolean }>>();
const KEEP = 150; // at most about 50 MB of icons

/**
 * The icon of a saved conversation: the page's uploaded picture, cropped square, or COVALink's chat icon. A picture on
 * another site is never fetched. Each picture is resized once per size, so asking again costs no work.
 */
export async function chatIcon(profileId: string, size: (typeof ICON_SIZES)[number], maskable = false): Promise<{ png: Buffer; stored: boolean }> {
  const live = z.uuid().safeParse(profileId).success ? await getLiveProfileById(profileId) : null;
  const key = live ? mediaKeyFromUrl((await getPublishedDocument(live, "trusted"))?.header.avatarUrl) : null;
  const id = `${key ?? "default"}:${size}:${maskable}`;
  let icon = made.get(id);
  if (!icon) {
    const mine = draw(key, size, maskable);
    made.set(id, mine);
    if (made.size > KEEP) made.delete(made.keys().next().value!);
    const forget = () => made.get(id) === mine && made.delete(id);
    // A picture that couldn't be read or drawn gets the default icon, never kept under the picture's key.
    mine.then((d) => key && d.fallback && forget(), forget);
    icon = mine;
  }
  const { png, fallback } = await icon;
  return { png, stored: !(key && fallback) };
}

/** A maskable icon keeps the picture inside the middle 80%, which round and squircle masks never cut. */
async function draw(key: string | null, size: number, maskable: boolean): Promise<{ png: Buffer; fallback: boolean }> {
  const picture = key ? await mediaStorage().read(key).catch(() => null) : null;
  if (picture) {
    try {
      const inner = maskable ? Math.round(size * 0.8) : size;
      const pad = (size - inner) / 2;
      const { dominant } = await sharp(picture).stats(); // fills the maskable margin, so round masks show no white ring
      const png = await sharp(picture)
        .resize(inner, inner, { fit: "cover" })
        .flatten({ background: "#ffffff" }) // a see-through picture would turn black on an iPhone
        .extend({ top: Math.floor(pad), bottom: Math.ceil(pad), left: Math.floor(pad), right: Math.ceil(pad), background: dominant })
        .png()
        .toBuffer();
      return { png, fallback: false };
    } catch (err) {
      logger.warn({ errName: (err as Error)?.name }, "Profile picture couldn't become an icon");
    }
  }
  return { png: await sharp(Buffer.from(DEFAULT_ICON)).resize(size, size).png().toBuffer(), fallback: true };
}
