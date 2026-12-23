import { Fragment } from "react";
import { parseLegalText, type Inline } from "@/features/legal/format";

/**
 * A site page's text as React elements. Text goes in as React text, never as HTML. Page headings (`#`, `##`) render
 * as h2 and h3, because the page's own title is the h1. Links open in the same tab for mailto and in a new one for https.
 */
function Runs({ runs }: { runs: Inline[] }) {
  return runs.map((run, i) =>
    run.type === "text" ? (
      <Fragment key={i}>{run.text}</Fragment>
    ) : (
      <a key={i} href={run.href} className="underline underline-offset-2" {...(run.href.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {run.text}
      </a>
    ),
  );
}

export function LegalText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className}>
      {parseLegalText(text).map((block, i) => {
        if (block.type === "heading") {
          const Tag = block.level === 1 ? "h2" : "h3";
          return (
            <Tag key={i} className={block.level === 1 ? "mt-8 mb-3 text-xl font-semibold" : "mt-6 mb-2 text-lg font-semibold"}>
              <Runs runs={block.runs} />
            </Tag>
          );
        }
        if (block.type === "list") {
          return (
            <ul key={i} className="my-3 list-disc space-y-1 pl-6">
              {block.items.map((item, j) => (
                <li key={j}>
                  <Runs runs={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="my-3 whitespace-pre-line">
            <Runs runs={block.runs} />
          </p>
        );
      })}
    </div>
  );
}
