import type { LegalPage } from "./model";

/** What the templates are filled from: the site's own settings. */
export interface TemplateContext {
  siteName: string;
  /** The host of the site's address, e.g. `links.example.com`. */
  host: string;
  /** Empty when none is set. */
  contactEmail: string;
  messaging: boolean;
  subscribe: boolean;
  presaveNotify: boolean;
  shortLinks: boolean;
  connectedApps: boolean;
  retentionDays: number;
}

const NOTE = "Review this text before you publish it. It describes how the software works, not your legal duties, and isn't legal advice.";

const contactLine = (c: TemplateContext) => (c.contactEmail ? `[${c.contactEmail}](mailto:${c.contactEmail})` : "the site's administrator");

function privacy(c: TemplateContext): string {
  return `${NOTE}

# Privacy

This page explains what ${c.siteName} (${c.host}) keeps about the people who use it. Questions: ${contactLine(c)}.

## Visitors to a page

- Viewing a page sets no cookies. If you answer or close "Your privacy", your browser remembers that in one cookie. If you open a page that has a lock or a content warning, one cookie keeps that page open for 30 days.
- Unless you turn off visit statistics, the site counts views and presses of buttons and links for the page's owner. A count records the kind of device (phone, tablet or computer), the website you came from when your browser says so, and the time. It doesn't record your IP address or your browser's full identity.
- A page's owner can have its links tell the website they lead to that a visit came from this site, and from which link. Nothing about you is added.
- Where the site can tell visitors apart, it counts repeat views with a scrambled daily identifier that can't be turned back into an address and changes every day.
- Counts are kept for ${c.retentionDays} days. You can stop being counted at any time: open Cookies at the foot of a profile or shop page and turn off Visit statistics. A browser that sends Global Privacy Control isn't counted, unless you allow it here.${c.shortLinks ? "\n- Short links keep only a number of clicks per day, until the link is deleted. If this site's short links use a separate address, your choice isn't sent there; only Global Privacy Control stops that count." : ""}
- Videos and music players on a page load from their own provider only after you press play. That provider may then set its own cookies and sees your address, under its own privacy policy. If you turn off Videos and music, the site asks you first.
- A page's profile picture can come from another website. Your browser then contacts that website when the page opens, whatever you chose, and it sees your address.
- The site also keeps scrambled forms of addresses for a short time to stop abuse. They are not the address itself.
${
  c.subscribe
    ? `
## Subscribing

If you give your email address to a page's owner, or your email address and name to open a locked part of a page, we send you an email first and share them with the owner only after you confirm. Confirming adds you to the owner's email list. The email that asks you to confirm has a link to remove your address.
`
    : ""
}${
  c.presaveNotify
    ? `
## Release emails

If you ask to be told when a release is out, we email you a link to confirm first. After you confirm, we keep your address to send one email when it's out, and delete it once that email has been handed over. We delete it after 48 hours if you don't confirm, within about a week after the release if the email couldn't be sent, and after 12 months at the latest. If you also choose to join the page's email list, the page's owner gets your address and it stays on that list until you leave it. Without that, the owner sees only how many people asked. Every email has a link that deletes your address.
`
    : ""
}${
  c.messaging
    ? `
## Messages

If you write to a page's owner, we keep your email address, the name you gave, and the messages until the conversation is deleted. We email a link to confirm your address before the message is sent. Your browser keeps a cookie for 30 days to reopen the conversation. It is set when you confirm a message or ask for an emailed sign-in code, and renewed when you use the conversation. You can delete a conversation at any time.
`
    : ""
}
## Reports

When you report a page we keep your report and, if you gave one, your email address. The email address is deleted when the report is closed, or after 90 days.

## Page owners

Owners give us an email address, a name and a password, which is stored only in scrambled form. They sign in with a cookie that keeps them signed in. If they turn on two-step sign-in, we also keep what is needed to check their codes, in encrypted form. The pictures, links and text on their pages are kept until they remove them. When an owner deletes their account, their pages and uploads are deleted with it.${
    c.connectedApps
      ? "\n\nAn owner can let their own AI app read their pages. We then keep which app it is, which pages it may read and when it last did. What the app reads goes to the company that runs it, under that company's own privacy policy. The owner can disconnect it at any time. The app gets totals of views and presses, never details about a visitor."
      : ""
  }

## Your choices

To ask what we keep about you or to have it removed, write to ${contactLine(c)}.
`;
}

function cookies(c: TemplateContext): string {
  return `${NOTE}

# Cookies

${c.siteName} sets no cookies when you view a page. You can choose whether videos and music from other sites play when you press them, and whether your visits are counted.

## Your choices

- Open Cookies at the foot of any profile or shop page to see or change your choices. They cover every page on this site, in this browser.
- Visit statistics are counted without cookies. Until you choose, your visits are counted.
- If your browser sends Global Privacy Control, both are off until you allow them here.

## What is set

- When you choose, your browser gets one cookie that remembers it for 6 months. It holds a version number and one letter for each choice, and nothing that identifies you. If you close the question without choosing, the cookie goes when you close your browser.
- When you open a page that has a lock or a content warning, your browser gets a cookie that keeps that page open for 30 days. It holds which page it is, until when it is open, and a signature. It is needed for the page to open, and is set for no other reason.
- Page owners who sign in get a cookie that keeps them signed in. It is needed for the site to work. With two-step sign-in, one more cookie waits up to 10 minutes for the code, and another remembers a device for 30 days if they ask for that.
- The dashboard remembers an owner's chosen colour mode and which of their pages they were editing, in cookies that are set only for signed-in owners.
${c.messaging ? "- If you confirm a message to a page's owner, or ask for an emailed sign-in code to reopen a conversation, your browser gets one cookie that lets you reopen your conversations for 30 days. It is renewed when you use a conversation. It is set for no other reason.\n" : ""}- A video or music player on a page loads only after you press play. Its provider may then set its own cookies, which this site doesn't control. If you turned off Videos and music, the site asks you first.

Nothing on this site uses advertising or tracking cookies.

Questions: ${contactLine(c)}.
`;
}

function terms(c: TemplateContext): string {
  return `${NOTE}

# Terms

These terms apply to everyone who uses ${c.siteName} at ${c.host}.

## Using the site

- Page owners are responsible for what they publish and for the links on their pages.
- You may not use the site to break the law, to harm others, or to disrupt the service.
- Our Community rules page says what isn't allowed on a page.
- Reports about a page go to the site's administrator, who may remove content or disable accounts that break these terms or the rules.

## Accounts

- Keep your password to yourself. You are responsible for what happens under your account.
- You can delete your account at any time. Your pages and uploads are deleted with it.

## The service

${c.siteName} is provided as it is, with no promise that it will always be available or free of errors. We may change or stop parts of it.${
    c.shortLinks ? "\n\nShort links redirect to the address the page owner chose. We don't control the sites they lead to." : ""
  }

## Contact

Questions about these terms: ${contactLine(c)}.
`;
}

function rules(c: TemplateContext): string {
  return `${NOTE}

# Community rules

These rules apply to every page on ${c.siteName}.

## Not allowed

- Scams, spam and fake accounts
- Bullying or harassment
- Selling restricted or illegal items
- Adult or sexual content
- Deliberately false information that could cause harm
- Content that encourages self-harm, or that endangers children
- Hate, or violence against people
- Intimate images shared without consent
- Material that infringes someone else's copyright or trademark

## Reporting a page

Use "Report" at the foot of the page. The site's administrator reviews every report. Pages that break these rules can be removed and their accounts disabled.

Questions: ${contactLine(c)}.
`;
}

function contact(c: TemplateContext): string {
  return `${NOTE}

# Contact

${c.contactEmail ? `Write to us at [${c.contactEmail}](mailto:${c.contactEmail}).\n\n` : ""}## What to write about

- Questions about ${c.siteName}
- Appeals about a decision on your own page
- Requests about your data (see our Privacy page)

To report someone else's page, use "Report" at the foot of that page.
`;
}

const TEMPLATES: Record<LegalPage, (c: TemplateContext) => string> = { privacy, cookies, terms, rules, contact };

/** The starting text for a site page, filled from the site's settings. Plain text in the format of `parseLegalText`. */
export const legalTemplate = (page: LegalPage, context: TemplateContext): string => TEMPLATES[page](context);
