import type { Metadata } from "next";
import { SubscribeToken } from "../subscribe-token";

export const metadata: Metadata = { title: "Remove your email", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** The token arrives in the link fragment and is posted only after a click. Headers: `tokenPageHeaders`. */
export default function SubscribeRemovePage() {
  return <SubscribeToken action="remove" />;
}
