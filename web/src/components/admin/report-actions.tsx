"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { TOUCH } from "@/components/admin/styles";
import { Button } from "@/components/ui/button";
import { setReportStatusAction } from "@/features/admin/actions";
import type { ReportStatus } from "@/features/reports/schema";

const ACTIONS: Record<ReportStatus, { to: ReportStatus; label: string; done: string }[]> = {
  open: [
    { to: "dismissed", label: "Dismiss", done: "Report dismissed." },
    { to: "actioned", label: "Mark acted on", done: "Report marked as acted on." },
  ],
  dismissed: [{ to: "open", label: "Reopen", done: "Report reopened." }],
  actioned: [{ to: "open", label: "Reopen", done: "Report reopened." }],
};

/** Status buttons for one report. The server checks `profiles.moderate`; the result is announced and focused (the row may leave the list). */
export function ReportActions({ reportId, status }: { reportId: string; status: ReportStatus }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const statusRef = useRef<HTMLParagraphElement>(null);

  const change = (to: ReportStatus, done: string) => {
    setMessage(null);
    startTransition(async () => {
      const result = await setReportStatusAction({ reportId, status: to });
      setMessage(result.ok ? { tone: "ok", text: result.data.changed ? done : "Nothing changed." } : { tone: "error", text: result.error });
      if (result.ok) router.refresh();
      requestAnimationFrame(() => statusRef.current?.focus());
    });
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {ACTIONS[status].map((a) => (
          <Button key={a.to} type="button" variant="outline" className={TOUCH} disabled={pending} onClick={() => change(a.to, a.done)}>
            {a.label}
          </Button>
        ))}
      </div>
      <p ref={statusRef} tabIndex={-1} role="status" aria-live="polite" className={message ? (message.tone === "error" ? "text-sm text-destructive outline-none" : "text-sm outline-none") : "sr-only"}>
        {message?.text}
      </p>
    </div>
  );
}
