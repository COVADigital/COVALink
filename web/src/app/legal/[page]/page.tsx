import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { LegalText } from "@/components/legal/legal-text";
import { isLegalPage } from "@/features/legal/model";
import { getLegalPage, getPublishedLegalPages } from "@/features/legal/service";
import { getSetting } from "@/features/settings/service";

/**
 * A site page the administrator wrote, at /legal/{page}: only while it is published; an unknown or unpublished page is a
 * real 404 (`instant = false`, as on the profile page). Plain text rendered as React elements, never HTML.
 */
export const instant = false;

const load = cache(async (segment: string) => {
  if (!isLegalPage(segment)) notFound();
  const [state, siteName] = await Promise.all([getLegalPage(segment), getSetting("site.name")]);
  if (!state.published) notFound();
  return { state, siteName };
});

export async function generateMetadata({ params }: PageProps<"/legal/[page]">): Promise<Metadata> {
  const { state, siteName } = await load((await params).page);
  return { title: { absolute: `${state.title} · ${siteName}` }, robots: { index: true, follow: true } };
}

export default async function LegalPage({ params }: PageProps<"/legal/[page]">) {
  const { state, siteName } = await load((await params).page);
  const others = (await getPublishedLegalPages()).filter((p) => p.page !== state.page);
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6">
      <p className="text-sm font-medium text-muted-foreground">{siteName}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-balance">{state.title}</h1>
      {state.updatedAt && (
        <p className="mt-2 text-sm text-muted-foreground">
          Last updated <time dateTime={state.updatedAt.toISOString()}>{state.updatedAt.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}</time>
        </p>
      )}
      <LegalText text={state.body} className="mt-6 leading-relaxed [&_h2:first-child]:mt-0" />
      {others.length > 0 && (
        <nav aria-label="Other site pages" className="mt-12 flex flex-wrap gap-x-5 gap-y-1 border-t pt-6 text-sm text-muted-foreground">
          {others.map((p) => (
            <a key={p.page} href={`/legal/${p.page}`} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline">
              {p.title}
            </a>
          ))}
        </nav>
      )}
    </main>
  );
}
