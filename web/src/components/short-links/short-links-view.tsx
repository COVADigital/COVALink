"use client";

import { Archive, ArchiveRestore, Check, Copy, Download, Ellipsis, Link2, Pencil, QrCode, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DESTRUCTIVE_OUTLINE } from "@/components/admin/styles";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { qrSvg } from "@/features/analytics/qr";
import { archiveShortLinkAction, deleteShortLinkAction } from "@/features/short-links/actions";
import type { ShortLinkRow } from "@/features/short-links/service";
import { ShortLinkDialog, type EditTarget } from "./short-link-dialog";
import { ShortLinkBento } from "./short-link-bento";

const number = new Intl.NumberFormat("en-US");
const PILL = "min-h-11 rounded-full px-4 sm:min-h-9";

/**
 * The link shortener: an intro with "Shorten a link", the four-card feature intro while the profile has no short
 * links, and the list once it has. QR codes are drawn in the browser from the short address, so a download needs no
 * request.
 */
export function ShortLinksView({ profileId, base, links, enabled }: { profileId: string; base: string; links: ShortLinkRow[]; enabled: boolean }) {
  const [dialog, setDialog] = useState<"new" | EditTarget | null>(null);
  const [status, setStatus] = useState("");
  const active = links.filter((l) => !l.archived);
  const archived = links.filter((l) => l.archived);
  const open = () => enabled && setDialog("new");

  return (
    <section className="grid gap-6 rounded-cl-lg border border-cl-line bg-cl-surface p-5 sm:p-8" aria-labelledby="sl-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <h2 id="sl-title" className="text-lg font-semibold">
            Shorten, share and track your links
          </h2>
          <p className="text-sm text-cl-ink-2">Short, simple links on your own site, with a QR code and click counts for each.</p>
        </div>
        <Button className={PILL} onClick={open} disabled={!enabled} data-testid="shorten-link">
          <Link2 aria-hidden="true" />
          Shorten a link
        </Button>
      </div>
      <p role="status" className="sr-only">
        {status}
      </p>
      {!enabled && (
        <p role="note" className="rounded-cl-md bg-cl-inset p-4 text-sm text-cl-ink-2">
          Short links are turned off on this server. Your links don&apos;t redirect until an administrator turns them back on.
        </p>
      )}
      {links.length === 0 ? (
        <ShortLinkBento base={base} onStart={open} disabled={!enabled} />
      ) : (
        <>
          <p className="text-sm text-cl-ink-2">
            Your own clicks aren&apos;t counted while you&apos;re signed in. To test a link, open it in a private window.
          </p>
          <LinkList title="Your short links" links={active} base={base} profileId={profileId} onEdit={setDialog} onStatus={setStatus} empty="All your short links are archived." />
          {archived.length > 0 && <LinkList title="Archived" links={archived} base={base} profileId={profileId} onEdit={setDialog} onStatus={setStatus} />}
        </>
      )}
      {dialog && (
        <ShortLinkDialog
          profileId={profileId}
          base={base}
          edit={dialog === "new" ? undefined : dialog}
          onOpenChange={(o) => !o && setDialog(null)}
          onSaved={setStatus}
        />
      )}
    </section>
  );
}

function LinkList({
  title,
  links,
  base,
  profileId,
  onEdit,
  onStatus,
  empty,
}: {
  title: string;
  links: ShortLinkRow[];
  base: string;
  profileId: string;
  onEdit: (t: EditTarget) => void;
  onStatus: (s: string) => void;
  empty?: string;
}) {
  return (
    <div className="grid gap-3">
      <h3 className="text-base font-medium">
        {title} <span className="text-cl-ink-2">({links.length})</span>
      </h3>
      {links.length === 0 ? (
        <p className="text-sm text-cl-ink-2">{empty}</p>
      ) : (
        <ul className="grid gap-3" data-testid="short-link-list">
          {links.map((l) => (
            <LinkRow key={l.id} link={l} base={base} profileId={profileId} onEdit={onEdit} onStatus={onStatus} />
          ))}
        </ul>
      )}
    </div>
  );
}

function LinkRow({ link, base, profileId, onEdit, onStatus }: { link: ShortLinkRow; base: string; profileId: string; onEdit: (t: EditTarget) => void; onStatus: (s: string) => void }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const short = `${base}${link.slug}`;
  const shown = short.replace(/^https?:\/\//, "");
  const qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(short))}`;

  function copy() {
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(short))
      .then(
        () => (setCopied(true), onStatus(`Copied ${shown}`), setTimeout(() => setCopied(false), 2000)),
        () => onStatus("Couldn't copy. Select the address and copy it yourself."),
      );
  }


  function act(fn: () => Promise<{ ok: boolean; error?: string } | null>, done: string) {
    setError(null);
    startTransition(async () => {
      const res = await fn().catch(() => null);
      if (!res?.ok) return setError(res?.error ?? "Couldn't reach the server. Check your connection and try again.");
      onStatus(done);
      router.refresh();
    });
  }

  return (
    <li className="grid gap-3 rounded-cl-md border border-cl-line p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid="short-link-row">
      <div className="grid min-w-0 gap-1">
        <p className="truncate font-medium">{link.label || link.slug}</p>
        <a href={short} target="_blank" rel="noopener noreferrer" className="w-fit max-w-full truncate text-sm text-cl-accent underline-offset-4 hover:underline">
          {shown}
        </a>
        <p className="truncate text-sm text-cl-ink-2" title={link.url}>
          → {link.url}
        </p>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-cl-ink-2" aria-label="Clicks">
          {(
            [
              ["7 days", link.clicks.last7],
              ["28 days", link.clicks.last28],
              ["All time", link.clicks.total],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex gap-1">
              <dt>{k}:</dt>
              <dd className="font-medium text-cl-ink tabular-nums">{number.format(v)}</dd>
            </div>
          ))}
        </dl>
        {error && (
          <p role="alert" className="text-sm text-cl-danger">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!link.archived && (
          <>
            <Button variant="outline" className={PILL} onClick={copy} aria-label={`Copy ${shown}`}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline" className={PILL} aria-label={`QR code for ${shown}`}>
                  <QrCode aria-hidden="true" />
                  QR code
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-sm" data-testid="short-link-qr">
                <DialogHeader>
                  <DialogTitle>QR code</DialogTitle>
                  <DialogDescription>Scanning it opens {shown}. Scans are counted as clicks.</DialogDescription>
                </DialogHeader>
                {/* eslint-disable-next-line @next/next/no-img-element -- a generated SVG data URL */}
                <img src={qr} alt={`QR code for ${shown}`} width={240} height={240} className="mx-auto size-60 rounded-cl-md border border-cl-line bg-white" />
                <DialogFooter>
                  <Button asChild className={PILL}>
                    <a href={qr} download={`covalink-${link.slug}-qr.svg`}>
                      <Download aria-hidden="true" />
                      Download SVG
                    </a>
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-11 rounded-full sm:size-9" aria-label={`More for ${shown}`} disabled={pending}>
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!link.archived && (
              <DropdownMenuItem onSelect={() => onEdit({ id: link.id, slug: link.slug, url: link.url, label: link.label })}>
                <Pencil aria-hidden="true" />
                Edit
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() =>
                act(
                  () => archiveShortLinkAction({ profileId, linkId: link.id, archived: !link.archived }),
                  link.archived ? `${shown} restored.` : `${shown} archived. It no longer redirects.`,
                )
              }
            >
              {link.archived ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
              {link.archived ? "Restore" : "Archive"}
            </DropdownMenuItem>
            {link.archived && (
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden="true" />
                Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {shown}?</AlertDialogTitle>
            <AlertDialogDescription>
              The link and its click counts are removed. Its ending stays retired, so nobody else can take it over. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className={DESTRUCTIVE_OUTLINE} onClick={() => act(() => deleteShortLinkAction({ profileId, linkId: link.id }), `${shown} deleted.`)}>
              Delete link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
