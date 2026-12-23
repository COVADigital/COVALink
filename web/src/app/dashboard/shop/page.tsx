import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { PILL_INK } from "@/components/editor/content/pill";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveProfile } from "@/features/profiles/active";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Shop", robots: { index: false, follow: false } };

export default function ShopIndexPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-40 w-full max-w-5xl" />}>
      <ShopIndex />
    </Suspense>
  );
}

/** Opens the active profile's shop, like the Insights index. The cookie is only a preference matched against the user's own profiles. */
async function ShopIndex() {
  const user = await requireUser();
  const { active } = await getActiveProfile(user.id);
  if (active) redirect(`/dashboard/profiles/${active.id}/shop`);
  return (
    <AppShell user={user} current="shop" empty="No profiles yet.">
      <main className="mx-auto grid w-full max-w-5xl gap-4 px-4 py-8 sm:px-6">
        <h1 className="text-xl font-semibold tracking-tight">Shop</h1>
        <div className="grid justify-items-start gap-4 rounded-3xl border border-dashed border-cl-line-strong p-6 text-sm text-cl-ink-2" data-testid="shop-no-profile">
          <p>Create a profile to add products to its shop.</p>
          <Link href="/dashboard/profiles" className={PILL_INK}>
            Create a profile
          </Link>
        </div>
      </main>
    </AppShell>
  );
}
