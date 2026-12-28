import { scriptJson } from "@/features/profiles/structured-data";

/** Structured data for search engines. The only place that writes raw HTML; `scriptJson` makes it safe. */
export function JsonLd({ data }: { data: object }) {
  // stack-audit-ignore sec.01 -- JSON.stringify output with every "<" escaped, so it can't leave the script tag
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(data) }} />;
}
