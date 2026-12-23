"use client";

import { SwitchRow } from "./fields";
import { PanelCard, PanelShell } from "./panel-shell";

/** Footer: the "About this account" pop-up link and the small "Made with COVALink" line at the bottom of the page. */
export function FooterPanel({
  showBranding,
  onChange,
  aboutAccount,
  onAboutAccount,
  onBack,
}: {
  showBranding: boolean;
  onChange: (v: boolean) => void;
  aboutAccount: boolean;
  onAboutAccount: (v: boolean) => void;
  onBack: () => void;
}) {
  return (
    <PanelShell title="Footer" onBack={onBack}>
      <PanelCard>
        <SwitchRow
          id="theme-about-account"
          label="Show About this account"
          hint="Visitors can open a pop-up with when you joined and your linked social accounts."
          checked={aboutAccount}
          onChange={onAboutAccount}
        />
        <SwitchRow id="theme-hide-branding" label="Hide COVALink footer" checked={!showBranding} onChange={(hide) => onChange(!hide)} />
      </PanelCard>
    </PanelShell>
  );
}
