import Link from "next/link";
import { ToolArt } from "@/components/audience/tool-art";
import { ToolsCarousel } from "@/components/audience/tools-carousel";
import { PILL_LINE } from "@/components/editor/content/pill";
import type { GrowthTool } from "@/features/audience/tools";

export function GrowthTools({ tools }: { tools: GrowthTool[] }) {
  return (
    <section aria-labelledby="tools-heading" className="grid min-w-0 gap-3.5">
      <h2 id="tools-heading" className="text-lg font-semibold tracking-tight">
        Tools to grow your audience
      </h2>
      <ToolsCarousel>
        {tools.map((t) => (
          <li key={t.id} data-tool={t.id} className="flex min-h-76 w-52.75 shrink-0 snap-start flex-col overflow-hidden rounded-3xl border border-cl-line bg-cl-surface">
            <ToolArt id={t.id} className="h-37.5 w-full shrink-0" />
            <div className="flex flex-1 flex-col p-3.5">
              <h3 className="text-sm font-semibold">{t.title}</h3>
              <p className="mt-1.5 mb-4 text-xs text-cl-ink-2">{t.text}</p>
              <Link href={t.href} aria-label={`${t.action}: ${t.title}`} className={`${PILL_LINE} mt-auto w-full ed-lg:min-h-9`}>
                {t.action}
              </Link>
            </div>
          </li>
        ))}
      </ToolsCarousel>
    </section>
  );
}
