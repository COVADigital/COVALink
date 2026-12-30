import { useId } from "react";
import type { FooterData } from "@/features/legal/footer";
import { UNLOCK_PAGE_PATH, type GatePage, type GateResult, type GateSource } from "@/features/links/gate-paths";
import type { ClosedPage, PageLock, PageWarning } from "@/features/profiles/page-access";
import { FooterLinks } from "./footer-links";
import { Picture } from "./picture";
import "./theme-fonts";

const older = (age: number) => ({ badge: `${age}+`, text: `This page is for people aged ${age} or older. Continue only if you are.` });
const WARNINGS: Record<PageWarning, { badge: string; text: string }> = {
  "18": older(18),
  "21": older(21),
  "25": older(25),
  sensitive: { badge: "Sensitive content", text: "This page may contain content that isn't suitable for everyone." },
};
const LOCKS: Record<PageLock, { label: string; wrong: string }> = {
  code: { label: "Code", wrong: "That code isn't right. Try again." },
  password: { label: "Password", wrong: "That password isn't right. Try again." },
};
const BUSY = "Too many tries. Wait 15 minutes, then try again.";
const NOT_KEPT = "Your browser didn't keep the page open. Allow cookies for this site, then try again.";

/**
 * The screen in front of a page with a lock or a warning, on its own address and in the editor's preview. A plain form,
 * so it works without JavaScript. It gets only what `ClosedPage` holds, never the page's document.
 */
export function PageGate({
  page,
  mode,
  profileId,
  footer,
  at = "home",
  result,
  src,
  unlock = false,
}: {
  page: ClosedPage;
  mode: "public" | "preview";
  profileId: string;
  footer?: FooterData;
  /** Which of the profile's pages the visitor asked for, and is brought back to. */
  at?: GatePage;
  /** How the last answer went. */
  result?: GateResult;
  src?: GateSource;
  /** The visitor came from an email that unlocks a block; `GateReturn` adds the pass to the form's address. */
  unlock?: boolean;
}) {
  const id = useId();
  const Root = mode === "public" ? "main" : "div";
  const NameTag = mode === "public" ? "h1" : "p";
  const warning = page.warning && WARNINGS[page.warning];
  const lock = page.lock && LOCKS[page.lock];
  const problem = result === "busy" ? BUSY : result === "open" ? NOT_KEPT : result === "wrong" ? lock?.wrong : undefined;
  return (
    <div className="pp-root" data-mode={mode} style={page.style}>
      <Root className="pp-container" data-testid="page-gate">
        <header className="pp-header" data-layout="classic">
          {page.picture && <Picture className="pp-avatar" src={page.picture} alt="" width={96} height={96} referrerPolicy="no-referrer" decoding="async" />}
          <NameTag className="pp-name">{page.name}</NameTag>
        </header>
        <div className="pp-gate">
          {page.unreadable ? (
            <p>This page isn&apos;t available right now.</p>
          ) : (
            <>
              {warning && (
                <>
                  <p className="pp-gate-badge">{warning.badge}</p>
                  <p>{warning.text}</p>
                </>
              )}
              {page.message && <p className="pp-gate-message">{page.message}</p>}
              {/* In the preview nothing can be typed or sent. */}
              <form method="post" action={UNLOCK_PAGE_PATH} inert={mode === "preview"} className="pp-gate-form">
                <input type="hidden" name="p" value={profileId} />
                <input type="hidden" name="page" value={at} />
                {src && <input type="hidden" name="src" value={src} />}
                {unlock && <input type="hidden" name="unlock" value="1" />}
                {lock && (
                  <>
                    <label htmlFor={id}>{lock.label}</label>
                    <input
                      id={id}
                      name="answer"
                      type={page.lock === "password" ? "password" : "text"}
                      inputMode={page.lock === "code" ? "numeric" : undefined}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      maxLength={64}
                      required
                      // Back from an answer that didn't work, the next thing to do is to type again.
                      autoFocus={mode === "public" && problem !== undefined}
                      aria-invalid={result === "wrong" ? true : undefined}
                      aria-describedby={problem ? `${id}-problem` : undefined}
                    />
                  </>
                )}
                {problem && (
                  <p id={`${id}-problem`} role="alert" className="pp-gate-problem">
                    {problem}
                  </p>
                )}
                <button type="submit" className="pp-btn">
                  {lock && !warning ? "Open page" : "Continue"}
                </button>
              </form>
            </>
          )}
        </div>
        {/* A closed page can still be reported. About this account is part of what is closed. */}
        {footer && <FooterLinks data={{ ...footer, about: undefined, banner: undefined }} profileId={profileId} inert={mode === "preview"} />}
      </Root>
    </div>
  );
}
