import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { visitorConversation } from "@/features/messaging/service";
import { messagingStatus } from "@/features/messaging/status";
import { visitorCookieName, visitorToken } from "@/features/messaging/visitor";
import { z } from "zod";
import { CodeGate } from "./code-gate";
import { VisitorConversation } from "./visitor-conversation";

export const metadata: Metadata = { title: "Your conversation", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function ConversationPage({ params }: PageProps<"/auth/messages/[id]">) {
  return (
    <main className="flex h-dvh flex-col items-center bg-cl-canvas text-cl-ink sm:p-6">
      <Suspense fallback={null}>
        <Conversation params={params} />
      </Suspense>
    </main>
  );
}

/**
 * A visitor's side of a conversation, for browsers that proved the visitor's address. Every other one, and every id
 * without a conversation, gets the same question for an emailed code.
 */
async function Conversation({ params }: Pick<PageProps<"/auth/messages/[id]">, "params">) {
  await connection(); // access depends on the time of the request
  const { id } = await params;
  const token = visitorToken((await cookies()).get(visitorCookieName())?.value);
  if (!z.uuid().safeParse(id).success) notFound();
  const found = await visitorConversation(id, token);
  if (!found) return <CodeGate id={id} />;
  const live = await getLiveProfileById(found.profileId);
  const name = (live && (await getPublishedDocument(live))?.header.displayName) || found.handle;
  const open = found.open && (await messagingStatus()).live;
  return <VisitorConversation id={id} name={name} href={live ? `/${live.handle}` : null} messages={found.messages} total={found.total} open={open} />;
}
