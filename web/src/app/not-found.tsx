import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { registrationDecision } from "@/features/setup/registration";

export const metadata: Metadata = { title: "Page not found" };

/** Offered only while sign-up is open. A courtesy: the sign-up hook enforces the policy. */
async function CreatePage() {
  await connection();
  try {
    if (!(await registrationDecision()).allowed) return null;
  } catch {
    return null;
  }
  return (
    <p className="text-sm">
      Want this to be your page?{" "}
      <Link href="/register" className="font-medium underline underline-offset-4">
        Create your page
      </Link>
    </p>
  );
}

/** Every unknown address, including a handle nobody has. The status stays 404. */
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center px-4 py-10 text-center">
      <div className="flex flex-1 flex-col items-center justify-center gap-6 pb-24">
        <svg viewBox="0 0 32 32" className="size-16" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="currentColor" />
          <circle cx="13" cy="16" r="5.5" fill="none" stroke="var(--background)" strokeWidth="2.5" />
          <circle cx="19" cy="16" r="5.5" fill="none" stroke="var(--background)" strokeWidth="2.5" />
        </svg>
        <h1 className="text-xl font-medium tracking-tight text-balance">The page you&apos;re looking for doesn&apos;t exist.</h1>
        <Suspense fallback={null}>
          <CreatePage />
        </Suspense>
      </div>
      <Link href="/" className="text-sm font-semibold tracking-tight focus-visible:underline focus-visible:outline-none">
        COVALink
      </Link>
    </main>
  );
}
