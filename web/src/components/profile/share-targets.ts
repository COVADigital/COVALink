import { Mail, type LucideIcon } from "lucide-react";
import { useState } from "react";

/** Sites and apps an address can be shared to, on the public page and in the editor. Each opens in a new tab with the address filled in. */
export const SHARE_TARGETS: { name: string; platform?: string; Icon?: LucideIcon; href: (url: string) => string }[] = [
  { name: "WhatsApp", platform: "whatsapp", href: (u) => `https://wa.me/?text=${u}` },
  { name: "Facebook", platform: "facebook", href: (u) => `https://www.facebook.com/sharer/sharer.php?u=${u}` },
  { name: "LinkedIn", platform: "linkedin", href: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
  { name: "X", platform: "x", href: (u) => `https://x.com/intent/post?url=${u}` },
  { name: "Telegram", platform: "telegram", href: (u) => `https://t.me/share/url?url=${u}` },
  { name: "Reddit", platform: "reddit", href: (u) => `https://www.reddit.com/submit?url=${u}` },
  { name: "Email", Icon: Mail, href: (u) => `mailto:?body=${u}` },
];

/** Copies `url`; "failed" also where the browser offers no clipboard (a page opened over plain http). */
export function useCopy(url: string) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = () =>
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(url))
      .then(
        () => {
          setState("copied");
          // So a second press says so again.
          setTimeout(() => setState("idle"), 4000);
        },
        () => setState("failed"),
      );
  return { state, copy };
}
