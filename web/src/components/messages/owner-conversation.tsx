"use client";

import { Ban, ChevronLeft, EllipsisVertical, Star, Trash } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormAlert } from "@/components/auth/form-field";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { blockAction, deleteConversationAction, markReadAction, replyAction, starAction, unblockAction } from "@/features/messaging/actions";
import { CLOSE_DAYS } from "@/features/messaging/settings";
import type { ActionResult } from "@/lib/errors";
import { Composer, Thread, useConversation, type ThreadMessage } from "./thread";

interface Conversation {
  id: string;
  email: string;
  name: string | null;
  starred: boolean;
  blocked: boolean;
  closed: boolean;
  messages: ThreadMessage[];
  total: number;
}

/** The open conversation in the inbox. `canSend`: messaging is on, here and on the server. */
export function OwnerConversation({ profileId, conversation: c, back, canSend }: { profileId: string; conversation: Conversation; back: string; canSend: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState<"block" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const one = { profileId, id: c.id };
  const name = c.name ?? c.email;
  useConversation(c.total, async (seen) => (await markReadAction({ ...one, seen })).ok);

  const run = (action: () => Promise<ActionResult>, after = () => {}) =>
    startTransition(async () => {
      setError(null);
      const res = await action().catch(() => null);
      if (!res?.ok) return setError(res?.error ?? "Couldn't reach the server. Check your connection and try again.");
      setAsking(null);
      after();
      router.refresh();
    });
  const send = async (message: string) => {
    const res = await replyAction({ ...one, message });
    return res.ok ? null : res.error;
  };
  const closed = c.blocked
    ? "You blocked this visitor. Unblock them to write again."
    : c.closed
      ? `Conversations close ${CLOSE_DAYS} days after the last message. The visitor can start a new one from your page.`
      : !canSend
        ? "Messages are off right now, so you can't answer."
        : null;

  return (
    <>
      <header className="flex items-center gap-1 border-b border-cl-line p-2 ed-md:pl-6">
        <Button asChild variant="ghost" size="icon" className="size-11 rounded-full ed-md:hidden">
          <Link href={back} aria-label="All conversations">
            <ChevronLeft aria-hidden="true" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1 py-1">
          <h2 className="truncate font-semibold">{name}</h2>
          {c.name && <p className="truncate text-sm text-cl-ink-2">{c.email}</p>}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 rounded-full"
          aria-label="Star this conversation"
          aria-pressed={c.starred}
          disabled={pending}
          onClick={() => run(() => starAction({ ...one, starred: !c.starred }))}
        >
          <Star aria-hidden="true" className={c.starred ? "fill-current" : ""} />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="size-11 rounded-full" aria-label="Conversation options">
              <EllipsisVertical aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {c.blocked ? (
              <DropdownMenuItem className="min-h-11" disabled={pending} onSelect={() => run(() => unblockAction({ profileId, email: c.email }))}>
                <Ban aria-hidden="true" /> Unblock visitor
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem className="min-h-11" onSelect={() => setAsking("block")}>
                <Ban aria-hidden="true" /> Block visitor…
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="min-h-11" variant="destructive" onSelect={() => setAsking("delete")}>
              <Trash aria-hidden="true" /> Delete conversation…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {!asking && error && <FormAlert message={error} />}
      <Thread messages={c.messages} me="owner" them={name} />
      {closed ? (
        <p role="note" className="border-t border-cl-line p-4 text-center text-sm text-cl-ink-2">
          {closed}
        </p>
      ) : (
        <Composer send={send} label={`Answer ${name}`} />
      )}
      <AlertDialog
        open={asking !== null}
        onOpenChange={(o) => {
          if (!o && !pending) setAsking(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking === "block" ? "Block this visitor?" : "Delete this conversation?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {asking === "block"
                ? `Messages from ${c.email} won't reach this profile any more, and their conversation shows as closed. You can unblock them under Configure.`
                : "It's deleted for the visitor too, and can't be brought back."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <FormAlert message={error} />
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 rounded-full" disabled={pending}>
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              className="min-h-11 rounded-full"
              disabled={pending}
              onClick={() => (asking === "block" ? run(() => blockAction(one)) : run(() => deleteConversationAction(one), () => router.replace(back)))}
            >
              {pending ? "Working…" : asking === "block" ? "Block" : "Delete for both"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
