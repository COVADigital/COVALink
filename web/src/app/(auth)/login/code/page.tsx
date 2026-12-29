import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { waitingSignIn } from "@/features/account/two-step";
import { CodeForm } from "./code-form";

export const metadata: Metadata = { title: "Enter your code", robots: { index: false, follow: false } };

export default function CodePage() {
  return (
    <>
      <h1 className="mb-6 text-xl font-semibold tracking-tight">Enter your code</h1>
      <Suspense>
        <Code />
      </Suspense>
    </>
  );
}

async function Code() {
  return <CodeForm waiting={await waitingSignIn(await headers())} />;
}
