"use client";

import type { ComponentProps } from "react";
import { sendPress, type Press } from "./press";

/** A link that counts its press (Email, Phone). Without `press` (the editor preview) it is a plain link. */
export function PressLink({ press, onClick, ...link }: ComponentProps<"a"> & { press?: Press }) {
  return (
    <a
      {...link}
      onClick={(e) => {
        if (press) sendPress(press);
        onClick?.(e);
      }}
    />
  );
}
