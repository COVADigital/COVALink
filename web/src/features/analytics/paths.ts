/** Public analytics paths (client-safe). */

/** Tracked navigation for a published link block (`app/go/[profileId]/[blockId]`), with the place of the rule that changed it for this visitor. */
export const clickPath = (profileId: string, blockId: string, rule?: number) => `/go/${profileId}/${blockId}${rule === undefined ? "" : `?r=${rule}`}`;

/** The `src` of a link address shared from the editor or the page's share menu, so its clicks can be told from those on the page. */
export const SHARED_LINK = "share";

/** Tracked navigation for one item of a published social block (`app/go/[profileId]/[blockId]/[index]`). */
export const socialClickPath = (profileId: string, blockId: string, index: number) => `/go/${profileId}/${blockId}/${index}`;

/** Tracked navigation for one service button of a published pre-save, by its service (`serviceKey`). */
export const itemClickPath = (profileId: string, blockId: string, item: string) => `/go/${profileId}/${blockId}/${item}`;

/** The view beacon endpoint (`app/api/v`). */
export const BEACON_PATH = "/api/v";

/** The query parameter QR codes add to a profile URL: `qr` (the Analytics QR code) or `card` (the business card). */
export const SOURCE_PARAM = "src";
