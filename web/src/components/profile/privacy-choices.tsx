"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useCallback, useId, useState, useSyncExternalStore, type FormEvent } from "react";
import { CHOICES_PATH } from "@/features/privacy/choices";
import { onChoices, privacyControl, readChoices, saveChoices } from "./choices-store";
import { PageDialog } from "./page-share";
import { useHydrated } from "./sheet-blocks";

const NOT_SAVED = "That wasn’t saved. Try again, or check whether your browser blocks cookies.";

const unanswered = () => !readChoices().asked && !privacyControl();

/** Where reading goes on once the banner is gone. */
function focusPage() {
  const main = document.querySelector<HTMLElement>("main");
  if (!main) return;
  main.tabIndex = -1;
  main.focus({ preventScroll: true });
}

/**
 * The privacy banner on a profile or shop page. The server decides whether this visitor is asked (`ask`), so it is in
 * the HTML from the start; an answer here or in another tab takes it away. A region, not a dialog: it never takes the focus or blocks the page. Without JavaScript its buttons
 * post a plain form and the visitor comes `back`.
 */
export function PrivacyBanner({ siteName, cookiesPage, ask, back }: { siteName: string; cookiesPage: boolean; ask: boolean; back: string }) {
  const id = useId();
  const hydrated = useHydrated();
  const asking = useSyncExternalStore(onChoices, unanswered, () => true) && ask;
  // Closed in a browser that keeps no cookie: gone for as long as this page is open.
  const [closed, setClosed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "failed" | "saved">("idle");
  const closeDialog = useCallback(() => setChoosing(false), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving") return;
    const letters = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? "--";
    setState("saving");
    const saved = await saveChoices(letters);
    if (letters === "--") {
      setClosed(true);
      setState("idle");
      focusPage();
      return;
    }
    setState(saved ? "saved" : "failed");
    if (saved) focusPage();
  }

  return (
    <>
      {asking && !closed && (
        <section className="pp-consent" aria-labelledby={id} data-nosnippet="">
          <form method="post" action={CHOICES_PATH} onSubmit={submit}>
            <input type="hidden" name="back" value={back} />
            {/* Focusable, so that it scrolls with the keyboard in a low window. */}
            <div className="pp-consent-text" role="group" aria-labelledby={id} tabIndex={0}>
              <h2 id={id}>Your privacy</h2>
              <p>
                {siteName} counts visits without cookies. Videos and music come from other sites, such as YouTube and Spotify, which may set cookies when you play them. You choose.
                {cookiesPage && (
                  <>
                    {" "}
                    <Link href="/legal/cookies" prefetch={false}>
                      About cookies
                    </Link>
                  </>
                )}
              </p>
            </div>
            <p className="pp-consent-problem" role="alert">
              {state === "failed" && NOT_SAVED}
            </p>
            <div className="pp-consent-actions">
              <button name="c" value="yy">
                Accept all
              </button>
              <button name="c" value="nn">
                Reject all
              </button>
              {/* Keeps its place from the start, so nothing moves once it works. */}
              <button type="button" className="pp-consent-choose" aria-haspopup="dialog" data-waiting={hydrated ? undefined : ""} onClick={() => setChoosing(true)}>
                Choose
              </button>
            </div>
            <button name="c" value="--" className="pp-consent-close" aria-label="Close without choosing">
              <X aria-hidden="true" />
            </button>
          </form>
        </section>
      )}
      {choosing && (
        <ChoicesDialog
          siteName={siteName}
          cookiesPage={cookiesPage}
          onClose={closeDialog}
          onSaved={() => {
            setState("saved");
            focusPage();
          }}
        />
      )}
      {/* Present from the start, so what appears in it is read out. */}
      <p className="sr-only" role="status">
        {state === "saved" && "Your privacy choice is saved."}
      </p>
    </>
  );
}

/** Your privacy choices: from Choose in the banner, and any time from Cookies in the footer. `inert`: the editor's preview, where nothing is saved. */
export function ChoicesDialog({ siteName, cookiesPage, inert = false, onClose, onSaved }: { siteName: string; cookiesPage: boolean; inert?: boolean; onClose: () => void; onSaved: () => void }) {
  const id = useId();
  // Mounted only by a press, so the browser is always there. The preview shows a visitor who hasn't chosen.
  const [now] = useState(() => (inert ? { media: "unset", stats: "unset" } : readChoices()));
  const [media, setMedia] = useState(now.media === "yes");
  const [stats, setStats] = useState(now.stats === "yes");
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");
  const signal = !inert && privacyControl() && now.media === "no" && now.stats === "no";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inert || state === "saving") return;
    const dialog = event.currentTarget.closest("dialog");
    const pressed = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    setState("saving");
    if (!(await saveChoices(pressed || `${media ? "y" : "n"}${stats ? "y" : "n"}`))) return setState("failed");
    // Closing gives the focus back to the button that opened this; the banner's may be gone, and then `onSaved` moves it.
    dialog?.close();
    onClose();
    onSaved();
  }

  const button = { "aria-disabled": inert || undefined, "aria-describedby": inert ? `${id}-inert` : undefined };
  return (
    <PageDialog title="Your privacy choices" onClose={onClose} className="pp-sheet-info">
      <form className="pp-choices" onSubmit={submit}>
        {signal ? (
          <p>Your browser asks sites not to share your data (Global Privacy Control), so both are off.</p>
        ) : (
          (now.media === "unset" || now.stats === "unset") && <p>Until you choose, visits are counted and a video plays when you press it.</p>
        )}
        <ul>
          <li>
            <div>
              <strong>Strictly necessary</strong>
              <span>Keeps the site working, such as signing in, messages you start and remembering this choice.</span>
            </div>
            <span className="pp-choices-always">Always on</span>
          </li>
          <li>
            <label htmlFor={`${id}-media`}>
              <strong>Videos and music</strong>
              <span id={`${id}-media-text`}>Players from other sites, such as YouTube and Spotify. They see your IP address and may set cookies when you play them.</span>
            </label>
            <input id={`${id}-media`} type="checkbox" className="pp-choices-switch" aria-label="Videos and music" aria-describedby={`${id}-media-text`} checked={media} onChange={(e) => setMedia(e.target.checked)} />
          </li>
          <li>
            <label htmlFor={`${id}-stats`}>
              <strong>Visit statistics</strong>
              <span id={`${id}-stats-text`}>Counts views and presses for the page’s owner, without cookies and without storing your IP address.</span>
            </label>
            <input id={`${id}-stats`} type="checkbox" className="pp-choices-switch" aria-label="Visit statistics" aria-describedby={`${id}-stats-text`} checked={stats} onChange={(e) => setStats(e.target.checked)} />
          </li>
        </ul>
        <p className="pp-choices-note">
          Your choice covers every page on {siteName} in this browser, for 6 months. You can change it any time under Cookies at the foot of a profile or shop page.
          {cookiesPage && (
            <>
              {" "}
              <a href="/legal/cookies" target="_blank" rel="noopener noreferrer">
                About cookies
              </a>
            </>
          )}
        </p>
        <p className="pp-consent-problem" role="alert">
          {state === "failed" && NOT_SAVED}
        </p>
        {inert && (
          <span id={`${id}-inert`} className="sr-only">
            Nothing is saved from the editor preview.
          </span>
        )}
        <div className="pp-consent-actions">
          <button className="pp-choices-save" {...button}>
            Save my choices
          </button>
          <button value="yy" {...button}>
            Accept all
          </button>
          <button value="nn" {...button}>
            Reject all
          </button>
        </div>
      </form>
    </PageDialog>
  );
}
