import type { AboutAccount } from "./about";

/** The About pop-up's wording. Pure: kept apart from the data loading so it can be tested and used anywhere. */
export interface AboutParagraph {
  text: string;
  /** Bullet points after the text. */
  items?: string[];
}

const month = (d: Date) => d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** Whole years from `from` to `to` (UTC calendar dates). */
function wholeYears(from: Date, to: Date): number {
  let years = to.getUTCFullYear() - from.getUTCFullYear();
  if (to.getUTCMonth() < from.getUTCMonth() || (to.getUTCMonth() === from.getUTCMonth() && to.getUTCDate() < from.getUTCDate())) years -= 1;
  return Math.max(0, years);
}

/** The pop-up's paragraphs. Pure: the same data, site name and time always give the same text. */
export function aboutParagraphs(data: Pick<AboutAccount, "handle" | "displayName" | "about" | "joined" | "platforms" | "shopOpen">, siteName: string, now: Date): AboutParagraph[] {
  const name = data.displayName.trim() || data.handle;
  const years = wholeYears(data.joined, now);
  const out: AboutParagraph[] = [
    ...(data.about ?? "").split("\n").filter((line) => line.trim()).map((text) => ({ text })),
    {
      text:
        years >= 1
          ? `${name} has been a member of ${siteName} for ${years} ${years === 1 ? "year" : "years"} and joined in ${month(data.joined)}.`
          : `${name} joined ${siteName} in ${month(data.joined)}.`,
    },
  ];
  if (data.platforms.length) out.push({ text: `The social media accounts linked to from ${name} are:`, items: data.platforms });
  if (data.shopOpen) out.push({ text: `${data.platforms.length ? "Besides social media accounts, " : ""}${data.handle} has a Shop.` });
  return out;
}
