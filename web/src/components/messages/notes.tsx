import { EmailSetupNote, VerifyToCollectNote, VisitorAddressNote } from "@/components/email-setup-note";

export interface MessagingState {
  emailReady: boolean;
  visitorsKnown: boolean;
  /** The operator's switch. */
  allowed: boolean;
  admin: boolean;
  ownerVerified: boolean;
}

/** Why visitors can't write yet, if they can't. */
export function MessagingNotes({ state, className }: { state: MessagingState; className?: string }) {
  if (!state.emailReady) return <EmailSetupNote admin={state.admin} className={className} />;
  if (!state.visitorsKnown) return <VisitorAddressNote messages admin={state.admin} className={className} />;
  if (!state.allowed)
    return (
      <p role="note" className={`rounded-cl-md bg-cl-inset p-3 text-sm text-cl-ink-2 ${className ?? ""}`}>
        Messages are turned off on this server, so nobody can write right now. Your conversations are kept.
      </p>
    );
  return state.ownerVerified ? null : <VerifyToCollectNote messages className={className} />;
}
