import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveProfile } from "@/features/profiles/active";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Messages", robots: { index: false, follow: false } };

export default function MessagesIndexPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-40 w-full max-w-5xl" />}>
      <MessagesIndex />
    </Suspense>
  );
}

/** Opens the active profile's inbox, like the Audience index. */
async function MessagesIndex() {
  const user = await requireUser();
  const { active } = await getActiveProfile(user.id);
  if (active) redirect(`/dashboard/profiles/${active.id}/messages`);
  return (
    <AppShell user={user} current="messages" empty="No profiles yet.">
      <main className="mx-auto grid w-full max-w-5xl gap-4 px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">Messages</h1>
        <div className="grid gap-3 rounded-xl border border-dashed p-6 text-sm text-muted-foreground" data-testid="messages-no-profile">
          <p>Create a profile, and visitors can write to you from its page.</p>
          <Button asChild size="sm" className="w-fit">
            <Link href="/dashboard/profiles">Create a profile</Link>
          </Button>
        </div>
      </main>
    </AppShell>
  );
}
