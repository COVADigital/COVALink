import type { Metadata } from "next";
import { ConfirmMessage } from "./confirm-message";

export const metadata: Metadata = { title: "Send your message", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** The token arrives in the link fragment and is posted only after a click. Headers: `tokenPageHeaders`. */
export default function ConfirmMessagePage() {
  return (
    <>
      <h1 className="mb-1 text-xl font-semibold tracking-tight">Send your message</h1>
      <ConfirmMessage />
    </>
  );
}
