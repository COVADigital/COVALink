"use client";

import { Monitor, Smartphone, Tablet } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { RULE_DEVICES } from "@/features/blocks/link-options";

/** The widths the preview lays the page out at, in CSS pixels. */
export const PREVIEW_SIZES = {
  phone: { label: "Phone", width: 390, Icon: Smartphone },
  tablet: { label: "Tablet", width: 820, Icon: Tablet },
  computer: { label: "Computer", width: 1280, Icon: Monitor },
} as const;
export type PreviewSize = keyof typeof PREVIEW_SIZES;

/** The size that shows what a visitor on this device gets. */
export const SIZE_OF_DEVICE: Record<keyof typeof RULE_DEVICES, PreviewSize> = { mobile: "phone", tablet: "tablet", desktop: "computer" };

/** A button showing the current preview size, opening the choice of sizes. */
export function PreviewSizeMenu({ size, onChange, className }: { size: PreviewSize; onChange: (size: PreviewSize) => void; className: string }) {
  const { label, Icon } = PREVIEW_SIZES[size];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Preview size: ${label}`} title="Preview size" className={className}>
          <Icon className="size-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuRadioGroup value={size} onValueChange={(v) => onChange(v as PreviewSize)} aria-label="Preview size">
          {Object.entries(PREVIEW_SIZES).map(([id, s]) => (
            <DropdownMenuRadioItem key={id} value={id} className="min-h-11 ed-lg:min-h-9">
              <s.Icon aria-hidden="true" />
              {s.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
