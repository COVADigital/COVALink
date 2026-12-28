import { MAX_FEEDBACK_URL } from "@/lib/validation/url";

/**
 * Client-safe descriptions of the installation settings for the admin forms.
 * The server schemas in `service.ts` remain the authority; a
 * unit test proves these bounds match them.
 */

export type SettingKind = "boolean" | "integer" | "text";

export interface SettingSpec {
  key: string;
  group: "site" | "registration" | "limits" | "audience" | "tools";
  label: string;
  description: string;
  kind: SettingKind;
  min?: number;
  max?: number;
  maxLength?: number;
  unit?: string;
  /** Security setting: only the super administrator can change it. */
  security: boolean;
}

export const SETTING_SPECS = [
  {
    key: "site.name",
    group: "site",
    label: "Site name",
    description: "Shown in page titles and the default profile description.",
    kind: "text",
    maxLength: 60,
    security: false,
  },
  {
    key: "site.feedbackUrl",
    group: "site",
    label: "Feedback address",
    description:
      "Adds “Got ideas? Share feedback” to the foot of dashboard pages, leading to this https:// address or to mailto: and one email address. Everyone with an account can see it. Leave it empty to hide the line.",
    kind: "text",
    maxLength: MAX_FEEDBACK_URL,
    security: false,
  },
  {
    key: "site.contactEmail",
    group: "site",
    label: "Contact email",
    description: "Where visitors can write to the administrator. It appears on the site pages (Privacy, Contact) and in the report form. Leave it empty to show none.",
    kind: "text",
    maxLength: 200,
    security: false,
  },
  {
    key: "site.sitemapEnabled",
    group: "site",
    label: "Sitemap",
    description:
      "Give search engines a list of the public pages and open shops at /sitemap.xml. Anyone can read it, so it shows the handles of public pages, except those hidden from search engines. The list can be up to an hour old.",
    kind: "boolean",
    security: false,
  },
  {
    key: "site.cookieBanner",
    group: "site",
    label: "Privacy choices banner",
    description:
      "Ask visitors on their first visit about videos and music from other sites and about visit statistics. Turned off, the choices stay behind Cookies at the foot of profile and shop pages. If your Cookies or Privacy page is already published, update its text to mention these choices.",
    kind: "boolean",
    security: false,
  },
  {
    key: "registration.enabled",
    group: "registration",
    label: "Public sign-up",
    description: "Allow anyone to create an account at /register.",
    kind: "boolean",
    security: true,
  },
  {
    key: "registration.inviteOnly",
    group: "registration",
    label: "Invite-only registration",
    description:
      "Invitations aren't available yet, so turning this on closes registration completely: nobody can create an account, even with public sign-up on.",
    kind: "boolean",
    security: true,
  },
  {
    key: "profiles.maxPerUser",
    group: "limits",
    label: "Profiles per account",
    description: "How many profiles each account can create. Existing profiles are kept when lowered.",
    kind: "integer",
    min: 1,
    max: 100,
    security: false,
  },
  {
    key: "media.quotaMb",
    group: "limits",
    label: "Image storage per account",
    description: "Uploads stop once an account's images reach this size.",
    kind: "integer",
    min: 1,
    max: 10240,
    unit: "MB",
    security: false,
  },
  {
    key: "media.uploadsPerHour",
    group: "limits",
    label: "Image uploads per hour",
    description: "Upload attempts allowed per account in each clock hour.",
    kind: "integer",
    min: 1,
    max: 1000,
    security: false,
  },
  {
    key: "analytics.retentionDays",
    group: "limits",
    label: "Analytics retention",
    description: "Older views and clicks are deleted when the operator runs analytics:purge (it isn't scheduled by COVALink).",
    kind: "integer",
    min: 1,
    max: 3650,
    unit: "days",
    security: false,
  },
  {
    key: "audience.subscribeEnabled",
    group: "audience",
    label: "Subscribe blocks",
    description:
      "Let profile owners collect visitors' email addresses with a Subscribe block. Visitors confirm by email, so it needs email delivery. Turning it off hides every Subscribe block and every block locked by email; collected contacts are kept.",
    kind: "boolean",
    security: false,
  },
  {
    key: "audience.presaveNotifyEnabled",
    group: "audience",
    label: "Pre-save release emails",
    description:
      "Let visitors ask for one email when a pre-saved release is out. Needs email delivery and published Terms and Privacy pages; add a part about release emails to a Privacy page you published earlier. Before turning it on, check that your mail server's DKIM signature covers the unsubscribe headers. Turning it off holds the emails; addresses are still deleted on time.",
    kind: "boolean",
    security: false,
  },
  {
    key: "audience.presaveDailyLimit",
    group: "audience",
    label: "Release emails per day",
    description: "The most release emails sent in 24 hours, for the whole site. The rest wait for the next day, up to 7 days after a release.",
    kind: "integer",
    min: 1,
    max: 100000,
    unit: "emails",
    security: false,
  },
  {
    key: "messaging.enabled",
    group: "audience",
    label: "Messages",
    description:
      "Let visitors write to profile owners from a Message button or block, and owners answer in their inbox. Visitors confirm by email, so it needs email delivery. Turning it off stops new messages both ways; existing conversations stay readable.",
    kind: "boolean",
    security: false,
  },
  {
    key: "shortLinks.enabled",
    group: "tools",
    label: "Short links",
    description:
      "Let profile owners make short links on this site's address that redirect anywhere. Turning it off stops every short link from redirecting and hides the tool; links and their click counts are kept.",
    kind: "boolean",
    security: false,
  },
  {
    key: "mediaKit.readProfiles",
    group: "tools",
    label: "Read public profiles for media kits",
    description:
      "Let profile owners fill a media kit's follower counts from their public Instagram, Facebook, Threads, TikTok or Bluesky profile. When used, this server requests that profile from the platform once. Turning it off hides the button; owners type their numbers in.",
    kind: "boolean",
    security: false,
  },
  {
    key: "connectedApps.enabled",
    group: "tools",
    label: "Connected apps",
    description:
      "Let people connect their own AI app to the profiles they choose. The app can read those profiles, and what it reads goes to the company that runs it. Needs this site's exact public https:// address in APP_URL. Turning it off stops every connected app at once.",
    kind: "boolean",
    security: true,
  },
] as const satisfies readonly SettingSpec[];

export type CatalogKey = (typeof SETTING_SPECS)[number]["key"];

export const SETTING_GROUPS = [
  { id: "site", title: "Site" },
  { id: "registration", title: "Registration" },
  { id: "limits", title: "Limits and retention" },
  { id: "audience", title: "Audience" },
  { id: "tools", title: "Tools" },
] as const;

export function settingSpec(key: string): SettingSpec | undefined {
  return SETTING_SPECS.find((s) => s.key === key);
}
