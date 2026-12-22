"use client";

import { EllipsisVertical, LogOut, Smartphone, Trash } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { Composer, Thread, useConversation, type ThreadMessage } from "@/components/messages/thread";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CLOSE_DAYS, conversationPath } from "@/features/messaging/settings";
import { useSaveChat } from "./save-chat";

const OFFLINE = "Couldn't reach the server. Check your connection and try again.";

/** The visitor's conversation with a page's owner. */
export function VisitorConversation({ id, name, href, icon, messages, total, open }: { id: string; name: string; href: string | null; icon: string; messages: ThreadMessage[]; total: number; open: boolean }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { canSave, save, dialog } = useSaveChat(name, icon);
  const post = (body: object) =>
    fetch(conversationPath(id), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", cache: "no-store" }).then((r) => r.status);
  useConversation(total, async (seen) => (await post({ do: "read", seen })) === 200);

  const send = async (message: string) => {
    const status = await post({ do: "send", message });
    if (status === 401) router.refresh(); // signed out or deleted meanwhile
    if (status === 200) return null;
    if (status === 429) return "That's a lot of messages in a short time. Try again later.";
    return status === 409 ? "This conversation is closed, so your message wasn't sent." : "Your message wasn't sent. Try again in a moment.";
  };
  const end = async (what: "leave" | "delete") => {
    setPending(true);
    setError(null);
    const status = await post({ do: what }).catch(() => 0);
    setPending(false);
    if (status !== 200 && status !== 401) return setError(status ? "That didn't work. Try again in a moment." : OFFLINE);
    if (href) window.location.assign(href);
    else router.refresh();
  };

  return (
    <div className="flex min-h-0 w-full max-w-2xl flex-1 flex-col bg-cl-surface sm:rounded-cl-lg sm:border sm:border-cl-line">
      <header className="flex items-center gap-3 border-b border-cl-line p-3 pl-4 sm:pl-6">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold">{name}</h1>
          {href && (
            // A full page load: public pages have headers of their own.
            <a href={href} className="text-sm text-cl-ink-2 underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
              Back to the page
            </a>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="size-11 rounded-full" aria-label="Conversation options">
              <EllipsisVertical aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canSave && (
              <DropdownMenuItem className="min-h-11" onSelect={save}>
                <Smartphone aria-hidden="true" /> Save to your device…
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="min-h-11" disabled={pending} onSelect={() => void end("leave")}>
              <LogOut aria-hidden="true" /> Sign out of this conversation here
            </DropdownMenuItem>
            <DropdownMenuItem className="min-h-11" variant="destructive" onSelect={() => setDeleting(true)}>
              <Trash aria-hidden="true" /> Delete conversation…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {!deleting && error && <FormAlert message={error} />}
      <Thread messages={messages} me="visitor" them={name} />
      <p className="px-4 pb-2 text-center text-xs text-cl-ink-2">
        You get an email when there&apos;s an answer. The conversation closes {CLOSE_DAYS} days after its last message.
        {canSave && (
          <>
            <br />
            <button type="button" onClick={save} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-cl-ink underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
              <Smartphone aria-hidden="true" className="size-4" /> Save this chat to your device
            </button>
          </>
        )}
      </p>
      {dialog}
      {open ? (
        <Composer send={send} label={`Message ${name}`} />
      ) : (
        <p role="note" className="border-t border-cl-line p-4 text-center text-sm text-cl-ink-2">
          This conversation is closed. You can still read it.
        </p>
      )}
      <AlertDialog open={deleting} onOpenChange={(o) => !pending && setDeleting(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>It&apos;s deleted for {name} too, and can&apos;t be brought back.</AlertDialogDescription>
          </AlertDialogHeader>
          <FormAlert message={error} />
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 rounded-full" disabled={pending}>
              Cancel
            </AlertDialogCancel>
            <Button variant="destructive" className="min-h-11 rounded-full" disabled={pending} onClick={() => void end("delete")}>
              {pending ? "Deleting…" : "Delete for both"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
