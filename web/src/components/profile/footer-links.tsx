"use client";

import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { getSocialPlatform, socialDestination } from "@/features/blocks/social-platforms";
import type { Block } from "@/features/blocks/block";
import { isPublicNow } from "@/features/blocks/visibility";
import type { FooterData } from "@/features/legal/footer";
import { aboutParagraphs } from "@/features/profiles/about-text";
import { MAX_REPORT_DETAILS, MAX_REPORT_RIGHTS_FIELD, REPORT_CATEGORIES, reportInputSchema, type ReportCategory } from "@/features/reports/schema";
import type { ViewDocument } from "./profile-view";
import { PageDialog } from "./page-share";

const joinedMonth = (d: Date) => d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** The stored facts the editor preview shares with the live page; everything else in the row is built from the draft. */
export interface PreviewSite {
  siteName: string;
  contactEmail?: string;
  pages: FooterData["pages"];
  handle: string;
  /** When the profile was created, in milliseconds. */
  createdAt: number;
}

/** What the editor preview shows: the live page's row, with the pop-ups built from the draft. Without `site` (tests), no site pages. */
export function previewFooter(document: ViewDocument, shopOpen: boolean, now: number, site?: PreviewSite): FooterData {
  const siteName = site?.siteName ?? "this site";
  const complete = document.blocks.filter((b): b is Block => !("incomplete" in b));
  const platforms = complete
    .filter((b) => b.type === "social" && isPublicNow(b, complete, now))
    .flatMap((b) => (b.type === "social" ? b.config.items.filter((i) => !i.hidden && socialDestination(i.platform, i.url)).map((i) => getSocialPlatform(i.platform)?.label) : []));
  const joined = new Date(site?.createdAt ?? now);
  const handle = site?.handle ?? document.header.displayName;
  return {
    siteName,
    pages: site?.pages ?? [],
    contactEmail: site?.contactEmail,
    about: document.settings.aboutAccount
      ? {
          handle,
          joined: joinedMonth(joined),
          paragraphs: aboutParagraphs(
            { handle, displayName: document.header.displayName, joined, platforms: [...new Set(platforms.filter((n): n is string => !!n))], shopOpen },
            siteName,
            new Date(now),
          ),
        }
      : undefined,
  };
}

/**
 * The row under the page's blocks: Cookies, Report, Privacy and About this account. Cookies and Privacy are links to
 * published site pages; Report and About open pop-ups. In the editor (`inert`) the pop-ups open but nothing is sent.
 */
export function FooterLinks({ data, profileId, image, inert }: { data: FooterData; profileId: string; image?: string; inert: boolean }) {
  const [open, setOpen] = useState<"report" | "about" | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const published = (page: string) => data.pages.some((p) => p.page === page);
  // In the editor preview a link must not navigate the dashboard away.
  const away = inert ? ({ target: "_blank", rel: "noopener noreferrer" } as const) : {};
  return (
    <nav className="pp-footer-links" aria-label="Page information">
      {published("cookies") && <Link href="/legal/cookies" prefetch={false} {...away}>Cookies</Link>}
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen("report")}>
        Report
      </button>
      {published("privacy") && <Link href="/legal/privacy" prefetch={false} {...away}>Privacy</Link>}
      {data.about && (
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen("about")}>
          About this account
        </button>
      )}
      {open === "report" && <ReportDialog data={data} profileId={profileId} inert={inert} onClose={close} />}
      {open === "about" && data.about && <AboutDialog data={data} about={data.about} image={image} onClose={close} />}
    </nav>
  );
}

/** About this account: picture, handle, the authenticity line, when the page joined and what it links to. Long text folds behind Read more. */
function AboutDialog({ data, about, image, onClose }: { data: FooterData; about: NonNullable<FooterData["about"]>; image?: string; onClose: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const textRef = useRef<HTMLDivElement>(null);
  // Only text taller than about six lines gets the button. Measured when the pop-up is shown and whenever the text resizes:
  // while it mounts the dialog isn't open yet, so it has no height.
  useEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded]);
  return (
    <PageDialog title="About this account" onClose={onClose} className="pp-sheet-info">
      {/* eslint-disable-next-line @next/next/no-img-element -- the page's own image, as the page shows it */}
      {image && <img className="pp-about-avatar" src={image} alt="" referrerPolicy="no-referrer" />}
      <div className="pp-about-id">
        <p className="pp-about-handle">{about.handle}</p>
        <p className="pp-about-note">To help keep our community authentic, we’re showing information about accounts on {data.siteName}.</p>
      </div>
      <hr className="pp-about-rule" />
      <div className="pp-about-body">
        <p className="pp-about-joined">
          <CalendarDays aria-hidden="true" />
          <strong>Joined</strong> {about.joined}
        </p>
        <div ref={textRef} className="pp-about-text" data-collapsed={expanded ? undefined : ""} data-overflow={!expanded && overflows ? "" : undefined}>
          {about.paragraphs.map((p, i) => (
            <div key={i}>
              <p>{p.text}</p>
              {p.items && (
                <ul>
                  {p.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
        {!expanded && overflows && (
          <button type="button" className="pp-about-more" aria-expanded="false" onClick={() => setExpanded(true)}>
            Read more...
          </button>
        )}
      </div>
    </PageDialog>
  );
}

type SendState = "idle" | "sending" | "done" | "busy" | "error";

const REPORT_ENDPOINT = "/api/report";

/** The report form: a category, what was seen, an optional email and, for copyright or trademark, the rights holder and work. */
function ReportDialog({ data, profileId, inert, onClose }: { data: FooterData; profileId: string; inert: boolean; onClose: () => void }) {
  const id = useId();
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [details, setDetails] = useState("");
  const [email, setEmail] = useState("");
  const [holder, setHolder] = useState("");
  const [work, setWork] = useState("");
  const [state, setState] = useState<SendState>("idle");
  const [problem, setProblem] = useState("");

  const link = (page: string) => data.pages.find((p) => p.page === page);
  const named = ["rules", "terms"].map(link).filter((p) => p !== undefined);
  const contact = link("contact");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inert || state === "sending") return;
    const body = { p: profileId, category: category ?? "", details, email: email.trim(), ...(category === "copyright" ? { rightsHolder: holder, work } : {}) };
    // A convenience only: the server checks everything again.
    const parsed = reportInputSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setProblem(
        !category
          ? "Choose what you want to report."
          : issue.path[0] === "email"
            ? "Enter a valid email address, or leave it empty."
            : issue.path[0] === "p"
              ? "This page can't be reported from here."
              : issue.message,
      );
      return;
    }
    setProblem("");
    setState("sending");
    try {
      const res = await fetch(REPORT_ENDPOINT, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", cache: "no-store" });
      setState(res.ok ? "done" : res.status === 429 ? "busy" : "error");
    } catch {
      setState("error");
    }
  }

  const status =
    state === "busy" ? "Too many reports right now. Try again later." : state === "error" ? "That didn’t work. Check what you wrote, and try again." : problem;

  return (
    <PageDialog title="Report this page" onClose={onClose} className="pp-sheet-info">
      {state === "done" ? (
        <div className="pp-report-done" role="status">
          <p>Thanks. Your report was sent.</p>
          <button type="button" className="pp-report-send" onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
            Close
          </button>
        </div>
      ) : (
        <form className="pp-report" onSubmit={submit} noValidate aria-label="Report this page">
          <p>
            If you’ve seen this page break our{" "}
            {named.length ? (
              named.map((p, i) => (
                <span key={p.page}>
                  {i > 0 && " or "}
                  <a href={`/legal/${p.page}`} target="_blank" rel="noopener noreferrer">
                    {p.title}
                  </a>
                </span>
              ))
            ) : (
              "rules"
            )}
            , you can report it. The site’s administrator reviews every report.
          </p>
          <fieldset className="pp-report-cats">
            <legend>What would you like to report?</legend>
            <div>
              {REPORT_CATEGORIES.map((c) => (
                <label key={c.slug} className="pp-report-chip">
                  <input type="radio" name={`${id}-category`} value={c.slug} checked={category === c.slug} onChange={() => setCategory(c.slug)} />
                  <span>{c.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {category === "copyright" && (
            <>
              <label className="pp-report-field">
                Rights holder
                <input value={holder} onChange={(e) => setHolder(e.target.value)} maxLength={MAX_REPORT_RIGHTS_FIELD} required autoComplete="off" />
              </label>
              <label className="pp-report-field">
                The work that was copied
                <input value={work} onChange={(e) => setWork(e.target.value)} maxLength={MAX_REPORT_RIGHTS_FIELD} required autoComplete="off" />
              </label>
            </>
          )}
          <label className="pp-report-field">
            What did you see?
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={MAX_REPORT_DETAILS} rows={4} required aria-describedby={`${id}-count`} />
            <span id={`${id}-count`} className="pp-report-count">
              {details.length} / {MAX_REPORT_DETAILS}
            </span>
          </label>
          <label className="pp-report-field">
            Your email (only if you want a reply)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="email" />
          </label>
          <p className="pp-report-status" role="alert">
            {status}
          </p>
          {inert && <p className="pp-report-status">Reports can’t be sent from the editor preview.</p>}
          <button type="submit" className="pp-report-send" disabled={inert || state === "sending"}>
            {state === "sending" ? "Sending…" : "Send report"}
          </button>
          {(contact || data.contactEmail) && (
            <div className="pp-report-other">
              <h3>Other options</h3>
              <ul>
                <li>
                  <strong>To appeal a decision about your own page, or for general help,</strong> please{" "}
                  {contact ? (
                    <a href="/legal/contact" target="_blank" rel="noopener noreferrer">
                      visit our Contact page
                    </a>
                  ) : (
                    <>
                      write to <a href={`mailto:${data.contactEmail}`}>{data.contactEmail}</a>
                    </>
                  )}
                  .
                </li>
              </ul>
            </div>
          )}
        </form>
      )}
    </PageDialog>
  );
}
