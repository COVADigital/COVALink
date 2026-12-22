import { MessagesSquare, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { AppShell } from "@/components/app-shell";
import { OwnerConversation } from "@/components/messages/owner-conversation";
import { MessagingNotes } from "@/components/messages/notes";
import { KeepFresh, LocalTime } from "@/components/messages/thread";
import { profileLinks } from "@/components/section-links";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listConversations, ownerConversation, type InboxFilter } from "@/features/messaging/service";
import { readMessaging } from "@/features/messaging/settings";
import { messagingStatus } from "@/features/messaging/status";
import { menuUnread } from "@/features/messaging/unread";
import { listOwnedProfiles } from "@/features/profiles/active";
import { getOwnedProfile } from "@/features/profiles/service";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Messages", robots: { index: false, follow: false } };

type Props = PageProps<"/dashboard/profiles/[id]/messages">;

export default function MessagesPage(props: Props) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-96 w-full max-w-5xl" />}>
      <Inbox {...props} />
    </Suspense>
  );
}

const FILTERS: [InboxFilter, string][] = [
  ["all", "All"],
  ["unread", "Unread"],
  ["starred", "Starred"],
];
const NOTHING: Record<InboxFilter, string> = {
  all: "No messages yet. When someone writes to you from your page, the conversation appears here.",
  unread: "Nothing new to read.",
  starred: "No starred conversations. Star one to find it here.",
};

/**
 * A profile's inbox: the conversations, and the open one (`?c=`) beside them, or alone on narrow screens. Owner only:
 * everything is read through owner-scoped queries, so any other id is a 404. Nothing here is cached.
 */
async function Inbox({ params, searchParams }: Props) {
  const user = await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  let profile;
  try {
    profile = await getOwnedProfile(user.id, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const show = FILTERS.find(([f]) => f === query.show)?.[0] ?? "all";
  const c = z.uuid().safeParse(query.c).data;
  const [list, open, status, owned, unread] = await Promise.all([
    listConversations(user.id, profile.id, show),
    c ? ownerConversation(user.id, profile.id, c) : null,
    messagingStatus(),
    listOwnedProfiles(user.id),
    menuUnread(user.id),
  ]);
  const settings = readMessaging(profile.messaging);
  const base = `/dashboard/profiles/${profile.id}/messages`;
  const href = (f: InboxFilter, conversation?: string) => {
    const q = new URLSearchParams({ ...(f !== "all" && { show: f }), ...(conversation && { c: conversation }) }).toString();
    return q ? `${base}?${q}` : base;
  };
  const focus = "outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset";

  return (
    <AppShell user={user} profileId={profile.id} current="messages" sub={profileLinks(owned, (pid) => `/dashboard/profiles/${pid}/messages`, profile.id, unread)}>
      <main className="flex h-[calc(100dvh-7.25rem-env(safe-area-inset-bottom))] min-h-112 ed-lg:h-dvh">
        <section aria-label="Conversations" className={`min-w-0 flex-1 flex-col overflow-y-auto border-cl-line [scrollbar-width:thin] ed-md:flex ed-md:max-w-88 ed-md:border-r ${c ? "hidden" : "flex"}`}>
          <div className="flex items-center justify-between gap-2 px-4 pt-6 pb-3 sm:px-6 ed-md:px-4">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight">Messages</h1>
              <p className="truncate text-sm text-cl-ink-2">/{profile.handle}</p>
            </div>
            <Button asChild variant="outline" className="min-h-11 rounded-full ed-lg:min-h-9">
              <Link href={`${base}/configure`}>
                <Settings2 aria-hidden="true" /> Configure
              </Link>
            </Button>
          </div>
          <MessagingNotes state={{ ...status, admin: can(user.role, "admin.access"), ownerVerified: user.emailVerified }} className="mx-4 mb-3 sm:mx-6 ed-md:mx-4" />
          {!settings.enabled && (
            <p role="note" className="mx-4 mb-3 rounded-cl-md bg-cl-inset p-3 text-sm text-cl-ink-2 sm:mx-6 ed-md:mx-4" data-testid="messages-off">
              Messages are off for this profile, so nobody can write to you from its page.{" "}
              <Link href={`${base}/configure`} className="font-medium text-cl-ink underline underline-offset-2">
                Turn them on
              </Link>
            </p>
          )}
          <nav aria-label="Show" className="flex gap-1.5 px-4 pb-3 sm:px-6 ed-md:px-4">
            {FILTERS.map(([f, label]) => (
              <Link
                key={f}
                href={href(f)}
                aria-current={f === show ? "page" : undefined}
                className={`grid min-h-11 place-items-center rounded-full px-4 text-sm ed-lg:min-h-9 ${focus} ${f === show ? "bg-cl-ink text-cl-surface" : "bg-cl-inset text-cl-ink hover:bg-cl-line"}`}
              >
                {label}
              </Link>
            ))}
          </nav>
          {list.length === 0 ? (
            <p className="px-4 py-6 text-sm text-cl-ink-2 sm:px-6 ed-md:px-4" data-testid="messages-empty">
              {NOTHING[show]}
            </p>
          ) : (
            <ul className="border-t border-cl-line">
              {list.map((m) => (
                <li key={m.id} className="border-b border-cl-line">
                  <Link href={href(show, m.id)} aria-current={m.id === c ? "true" : undefined} className={`grid gap-0.5 px-4 py-3 text-sm hover:bg-cl-inset sm:px-6 ed-md:px-4 ${focus} ${m.id === c ? "bg-cl-inset" : ""}`}>
                    <span className="flex items-center gap-2">
                      {m.unread && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-cl-accent" />}
                      <span className={`min-w-0 flex-1 truncate ${m.unread ? "font-semibold" : "font-medium"}`}>{m.name ?? m.email}</span>
                      {m.unread && <span className="sr-only">Unread</span>}
                      <LocalTime at={m.lastMessageAt} className="shrink-0 text-xs text-cl-ink-2" />
                    </span>
                    <span dir="auto" className="truncate text-cl-ink-2">
                      {m.last}
                    </span>
                    {(m.starred || m.blocked) && <span className="text-xs text-cl-ink-2">{[m.starred && "Starred", m.blocked && "Blocked"].filter(Boolean).join(" · ")}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Conversation" className={`min-w-0 flex-1 flex-col ed-md:flex ${c ? "flex" : "hidden"}`}>
          {open ? (
            <OwnerConversation key={open.id} profileId={profile.id} conversation={open} back={href(show)} canSend={status.live && settings.enabled} />
          ) : (
            <div className="m-auto grid max-w-xs justify-items-center gap-3 p-6 text-center text-sm text-cl-ink-2">
              <KeepFresh />
              <MessagesSquare aria-hidden="true" className="size-6" />
              {c ? (
                <>
                  <p role="alert">This conversation isn&apos;t here any more. You or the visitor may have deleted it.</p>
                  <Button asChild variant="outline" className="min-h-11 rounded-full">
                    <Link href={href(show)}>All conversations</Link>
                  </Button>
                </>
              ) : (
                <p>Choose a conversation to read it.</p>
              )}
            </div>
          )}
        </section>
      </main>
    </AppShell>
  );
}
