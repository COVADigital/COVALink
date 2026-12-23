/**
 * The plain-text format of the site pages, parsed into typed blocks. Pure and client-safe; nothing here produces HTML.
 * - `# ` and `## ` start a heading, `- ` a list item, a blank line ends a paragraph.
 * - `[text](https://…)` and `[text](mailto:…)` are links. Any other address leaves the whole thing as literal text.
 * - Everything else, `<tags>` included, is literal text.
 */

export type Inline = { type: "text"; text: string } | { type: "link"; text: string; href: string };
export type LegalBlock =
  | { type: "heading"; level: 1 | 2; runs: Inline[] }
  | { type: "paragraph"; runs: Inline[] }
  | { type: "list"; items: Inline[][] };

const LINK = /\[([^\]\n]{1,200})\]\(([^)\s]{1,2048})\)/g;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

/** The address of a link target when it is allowed (https with a host and no credentials, or mailto with one address); else null. */
export function safeHref(raw: string): string | null {
  if (/^mailto:/i.test(raw)) {
    const address = raw.slice(7);
    return EMAIL.test(address) && address.length <= 254 ? `mailto:${address}` : null;
  }
  if (!/^https:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function parseInline(text: string): Inline[] {
  const runs: Inline[] = [];
  let last = 0;
  const push = (to: number) => {
    if (to > last) runs.push({ type: "text", text: text.slice(last, to) });
  };
  for (const m of text.matchAll(LINK)) {
    const href = safeHref(m[2]);
    if (!href) continue; // stays literal text
    push(m.index);
    runs.push({ type: "link", text: m[1], href });
    last = m.index + m[0].length;
  }
  push(text.length);
  return runs;
}

export function parseLegalText(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let paragraph: string[] = [];
  let list: Inline[][] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", runs: parseInline(paragraph.join("\n")) });
    if (list.length) blocks.push({ type: "list", items: list });
    paragraph = [];
    list = [];
  };
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const heading = /^(##?) (\S.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (heading) {
      flush();
      blocks.push({ type: "heading", level: heading[1].length as 1 | 2, runs: parseInline(heading[2].trim()) });
    } else if (/^- \S/.test(line)) {
      if (paragraph.length) flush();
      list.push(parseInline(line.slice(2).trim()));
    } else {
      if (list.length) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}
