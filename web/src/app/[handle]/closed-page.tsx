import { GateReturn } from "@/components/profile/gate-return";
import { PageGate } from "@/components/profile/page-gate";
import { gateQuery, type GatePage } from "@/features/links/gate-paths";
import type { ClosedPage as ClosedPageData } from "@/features/profiles/page-access";
import type { LiveProfile } from "@/features/profiles/public";
import { loadFooter } from "./footer-data";

const footerNow = (handle: string) => loadFooter(handle, Date.now());

/** What each of a profile's public pages shows while its lock or warning is in front of it. */
export async function ClosedPage({ page, live, at, searchParams }: { page: ClosedPageData; live: LiveProfile; at: GatePage; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [footer, query] = await Promise.all([footerNow(live.handle), searchParams]);
  return (
    <>
      <PageGate page={page} mode="public" at={at} profileId={live.id} footer={footer} {...gateQuery(query)} />
      <GateReturn />
    </>
  );
}
