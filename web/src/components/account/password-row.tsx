"use client";

import { useEffect, useRef, useState } from "react";
import { PILL_LINE } from "@/components/editor/content/pill";
import { ChangePasswordForm } from "./change-password-form";

/** The password row: a short description, and the change form opened in place on request. */
export function PasswordRow() {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (open) document.getElementById("currentPassword")?.focus();
    else if (opened.current) toggleRef.current?.focus();
    opened.current = open;
  }, [open]);

  return (
    <div className="grid gap-4">
      <div className="grid justify-items-start gap-3">
        <div className="grid gap-1">
          <h3 className="text-base font-medium">Password</h3>
          <p className="text-sm text-cl-ink-2">Change the password you sign in with. You can sign out your other devices at the same time.</p>
        </div>
        <button
          ref={toggleRef}
          type="button"
          className={PILL_LINE}
          aria-expanded={open}
          aria-controls="change-password"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "Cancel" : "Change password"}
        </button>
      </div>
      <div id="change-password" hidden={!open} className="border-t border-cl-line pt-4">
        {open && <ChangePasswordForm />}
      </div>
    </div>
  );
}
