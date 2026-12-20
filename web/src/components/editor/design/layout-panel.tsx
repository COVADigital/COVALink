"use client";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { headerOf, largeImage } from "@/features/themes/header";
import { ALIGNS, AVATAR_SHAPES, AVATAR_SIZES, SPACINGS, WIDTHS } from "@/features/themes/schema";
import { ChoiceGroup } from "./choice-tiles";
import { themeFieldId } from "./fields";
import { ALIGN_LABELS, SCALE_LABELS, SHAPE_LABELS, SPACING_LABELS, WIDTH_LABELS, type PanelProps } from "./model";
import { PanelCard, PanelShell } from "./panel-shell";

/** Layout: page width, spacing, alignment and the avatar. */
export function LayoutPanel({ list, theme, onBack }: PanelProps) {
  return (
    <PanelShell title="Layout" onBack={onBack}>
      <PanelCard>
        <ChoiceGroup
          inline
          legend="Width"
          name="layout-width"
          testId="width"
          value={theme.layout.width}
          choices={WIDTHS.map((v) => ({ value: v, label: WIDTH_LABELS[v] }))}
          onChange={(v) => list.update("layout.width", v)}
        />
        <ChoiceGroup
          inline
          legend="Spacing"
          name="layout-spacing"
          testId="spacing"
          value={theme.layout.spacing}
          choices={SPACINGS.map((v) => ({ value: v, label: SPACING_LABELS[v] }))}
          onChange={(v) => list.update("layout.spacing", v)}
        />
        <ChoiceGroup
          inline
          legend="Alignment"
          name="layout-align"
          testId="align"
          value={theme.layout.align}
          choices={ALIGNS.map((v) => ({ value: v, label: ALIGN_LABELS[v] }))}
          onChange={(v) => list.update("layout.align", v)}
        />
        {largeImage(headerOf(theme).layout) && (
          <p className="rounded-2xl bg-cl-inset px-4 py-3 text-sm text-cl-ink-2">Your header layout draws the profile image its own way, so the avatar settings below don&apos;t change it.</p>
        )}
        <ChoiceGroup
          inline
          legend="Avatar shape"
          name="avatar-shape"
          testId="avatar-shape"
          value={theme.avatar.shape}
          choices={AVATAR_SHAPES.map((v) => ({ value: v, label: SHAPE_LABELS[v] }))}
          onChange={(v) => list.update("avatar.shape", v)}
        />
        <ChoiceGroup
          inline
          legend="Avatar size"
          name="avatar-size"
          testId="avatar-size"
          value={theme.avatar.size}
          choices={AVATAR_SIZES.map((v) => ({ value: v, label: SCALE_LABELS[v] }))}
          onChange={(v) => list.update("avatar.size", v)}
        />
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor={themeFieldId("avatar.ring")}>Accent ring around the avatar</Label>
          <Switch id={themeFieldId("avatar.ring")} checked={theme.avatar.ring} onCheckedChange={(v) => list.update("avatar.ring", v)} />
        </div>
      </PanelCard>
    </PanelShell>
  );
}
