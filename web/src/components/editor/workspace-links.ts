/** Workspace destinations for the dashboard shell and the editor. Plain data, so server and client can both use it. */
export interface WorkspaceLink {
  href: string;
  label: string;
  icon: "home" | "profiles" | "analytics" | "shop" | "audience" | "messages" | "card" | "shortLinks" | "mediaKit" | "account" | "admin";
  /** Where the sidebar lists it; without one it is in the first group. */
  group?: "tools" | "foot";
  /** Conversations with something new to read. */
  unread?: number;
}

/** The order navigation lists them in, in the sidebar and the drawer: the main pages, then Tools, then the foot. */
export const groupLinks = (links: WorkspaceLink[]) => ({
  main: links.filter((l) => !l.group),
  tools: links.filter((l) => l.group === "tools"),
  foot: links.filter((l) => l.group === "foot"),
});

/** Like the dashboard header, Insights, Shop, Audience and Messages open the active profile's own page. */
export function workspaceLinks(canAdmin: boolean, activeProfileId: string | null, unread = 0): WorkspaceLink[] {
  return [
    { href: "/dashboard", label: "Home", icon: "home" },
    { href: "/dashboard/profiles", label: "Profiles", icon: "profiles" },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/analytics` : "/dashboard/analytics",
      label: "Insights",
      icon: "analytics",
    },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/shop` : "/dashboard/shop",
      label: "Shop",
      icon: "shop",
    },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/audience` : "/dashboard/audience",
      label: "Audience",
      icon: "audience",
    },
    {
      href: activeProfileId ? `/dashboard/profiles/${activeProfileId}/messages` : "/dashboard/messages",
      label: "Messages",
      icon: "messages",
      unread,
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
