"use client";

import { Share, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { ShareDialog, type Shared } from "./page-share";

/**
 * The pop-up panel over the public page: a title, a scrolling body, an optional action pill at the
 * bottom left and share and close circles at the bottom right. On a phone it fills the screen from the bottom.
 * Mount it only while open; Escape, Close and a press beside it close it, and the native dialog traps focus.
 */
export function Sheet({ title, onClose, share, action, children }: { title: string; onClose: () => void; share?: Shared; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  const [sharing, setSharing] = useState(false);
  return (
    <dialog
      ref={(d) => {
        if (d && !d.open) d.showModal();
      }}
      className="pp-sheet pp-panel"
      aria-labelledby={id}
      // React passes a close event on from the share pop-up inside; only this dialog's own closing counts.
      onClose={(e) => e.target === e.currentTarget && onClose()}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="pp-panel-body">
        <h2 id={id} className="pp-panel-title">
          {title}
        </h2>
        <div className="pp-panel-scroll" tabIndex={0}>
          {children}
        </div>
        <div className="pp-panel-foot">
          {action}
          <div className="pp-panel-end">
            {share && (
              <button type="button" aria-label="Share" aria-haspopup="dialog" onClick={() => setSharing(true)}>
                <Share aria-hidden="true" />
              </button>
            )}
            <button type="button" aria-label="Close" onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
              <X aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      {sharing && share && <ShareDialog title="Share link" item={share} onClose={() => setSharing(false)} />}
    </dialog>
  );
}
