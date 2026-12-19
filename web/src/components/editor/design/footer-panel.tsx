"use client";

import { SwitchRow } from "./fields";
import { PanelCard, PanelShell } from "./panel-shell";

/** Footer: the small "Made with COVALink" line at the bottom of the page. */
export function FooterPanel({ showBranding, onChange, onBack }: { showBranding: boolean; onChange: (v: boolean) => void; onBack: () => void }) {
  return (
    <PanelShell title="Footer" onBack={onBack}>
      <PanelCard>
        <SwitchRow id="theme-hide-branding" label="Hide COVALink footer" checked={!showBranding} onChange={(hide) => onChange(!hide)} />
      </PanelCard>
    </PanelShell>
  );
}
