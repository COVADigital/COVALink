import type { Metadata } from "next";
import { Suspense } from "react";
import { ShopPage, ShopSkeleton } from "@/components/shop/shop-page";

export const metadata: Metadata = { title: "Shop", robots: { index: false, follow: false } };

export default function ProfileShopPage({ params, searchParams }: PageProps<"/dashboard/profiles/[id]/shop">) {
  return (
    <Suspense fallback={<ShopSkeleton />}>
      <ShopPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}
