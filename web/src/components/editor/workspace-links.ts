/** Workspace destinations for the dashboard shell and the editor. Plain data, so server and client can both use it. */
export interface WorkspaceLink {
  href: string;
  label: string;
  icon: "home" | "profiles" | "analytics" | "audience" | "card" | "shortLinks" | "mediaKit" | "account" | "admin";
  /** Where the sidebar lists it; without one it is in the first group. */
  group?: "tools" | "foot";
}

/** Like the dashboard header, Insights and Audience open the active profile's own page. */
export function workspaceLinks(canAdmin: boolean, activeProfileId: string | null): WorkspaceLink[] {
  return [
    { href: "/dashboard", label: "Home", icon: "home" },
    { href: "/dashboard/profiles", label: "Profiles", icon: "profiles" },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/analytics` : "/dashboard/analytics",
      label: "Insights",
      icon: "analytics",
    },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/audience` : "/dashboard/audience",
      label: "Audience",
      icon: "audience",
    },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/card` : "/dashboard/card",
      label: "Business card",
      icon: "card",
      group: "tools",
    },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/media-kit` : "/dashboard/media-kit",
      label: "Media kit",
      icon: "mediaKit",
      group: "tools",
    },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/short-links` : "/dashboard/short-links",
      label: "Link shortener",
      icon: "shortLinks",
      group: "tools",
    },
    { href: "/dashboard/account", label: "Account", icon: "account", group: "foot" },
    ...(canAdmin ? [{ href: "/admin", label: "Administration", icon: "admin", group: "foot" } as const] : []),
  ];
}
