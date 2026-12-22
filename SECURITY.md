# Security

## Supported versions

COVALink hasn't had its first release yet. Until it does, security fixes go to the `master` branch. After the first release, security fixes go to the latest release only.

## Reporting a vulnerability

**Please don't report security problems in public issues, discussions or pull requests.** Report them privately through GitHub's private vulnerability reporting: on this repository's **Security** tab, choose **Report a vulnerability** ([how it works](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).

Please include the affected version or commit, how to reproduce the problem, and what an attacker could do with it. Don't include real people's data, and don't test against installations you don't operate. Reports are answered as soon as possible, and fixes are coordinated with the reporter before details are published.

## How COVALink protects accounts and data

This section describes current behavior, so operators and contributors can judge it. Each control is covered by the automated test suites ([docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#quality-checks)).

### Setup, registration and roles

- **First administrator:** created only through `/setup`, authorized by the operator's `SETUP_TOKEN` (compared in constant time). Setup runs in one transaction under an advisory lock, so concurrent attempts produce exactly one administrator, and database constraints allow at most one super administrator. Setup can't be reused while the database exists. If the database is lost or replaced with an empty one, setup opens again to anyone holding the token, so keep it secret and rotate it if it was shared.
- **Registration:** every sign-up, through the interface or the API, is forced to an ordinary role and an active account. Sign-up is refused until setup completes, while registration is disabled, and in invite-only mode. Role and ban fields can't be set or changed through the account API.
- **Privileged changes** re-read the acting administrator's role inside the transaction, with row locks. Nobody can change their own role or status, administrators can manage only ordinary users, only the super administrator grants or removes administrator rights, and the super administrator role is never granted or changed. Each change writes an audit entry atomically with it.

### Sessions and routes

- Database-backed sessions expire after 30 days and are refreshed daily. Every check reads the current session and user records; nothing is cached in the cookie.
- Disabling an account deletes all its sessions in the same transaction and takes its public profiles offline on the next request. Signing out deletes the session. Expired or forged cookies resolve to no user.
- `/dashboard` and `/admin` require a session, and each page checks the user's capabilities on the server. Authenticated responses are never cached.
- Post-login redirects accept only internal paths.

### Request forgery and rate limits

- Origin checks are always on: cookie-bearing cross-origin requests, and requests without an origin, are refused.
- Rate limits are stored in PostgreSQL: sign-in 5 per minute, sign-up 5 per 10 minutes, password reset and verification email 3 per 10 minutes, password change 10 per 10 minutes, account deletion 5 per 10 minutes per account, and 100 per minute otherwise.
- **Client addresses** come from `X-Forwarded-For` or `X-Real-IP` only when `TRUST_PROXY=true`. The default, `false`, trusts no forwarding header, so all clients share one bucket per endpoint. Set `true` only behind a proxy verified to overwrite both headers ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#trust_proxy)).

### Security headers

Every response, including API routes and the app's own redirects, carries these headers, and `X-Powered-By` is removed:

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; manifest-src 'self'; worker-src 'self' blob:` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()` |

- **Redirects Next.js answers before the app runs** carry none of these headers; the page they lead to does. They are the forward of old subscriber links (`/subscribe/confirm` and `/subscribe/remove`) to `/auth/subscribe/…`, the removal of a trailing slash, and the merging of repeated slashes or backslashes.
- **Public profile pages** have the same policy, except that `frame-src` allows exactly the four video and music player origins: `https://www.youtube-nocookie.com/embed/ https://player.vimeo.com/video/ https://open.spotify.com/embed/ https://w.soundcloud.com/player/`. Every other route keeps `frame-src 'none'`.
- **Uploaded media, QR codes, the business card and contacts downloads, contact cards, and the password-reset, verification, subscriber confirm and remove pages, and visitors' conversation pages** send their own complete header sets instead, so every header appears once.
- **`img-src https:`** allows profile owners to use externally hosted avatars. A visitor's browser then contacts that host, which learns their IP address and user agent; the page URL isn't sent.
- **`'unsafe-inline'` for scripts and styles** is required by Next.js's inline bootstrap scripts with partial prerendering, which nonces don't support. It's mitigated by React's escaping, no use of `dangerouslySetInnerHTML`, no third-party script origins, and the locked-down `object-src`, `base-uri`, `form-action` and `frame-ancestors`.
- **HSTS** isn't sent by the app. Configure it at the TLS-terminating proxy ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#hsts-traefik-once-https-works)).

### Profiles and content

- **Ownership:** every profile read and write is scoped to its owner on the server. Another user's profile, or a malformed identifier, yields "not found", with no data and no change.
- **Narrow, strict contracts:** a profile save accepts exactly the header and SEO fields, the footer setting, the follower total, the block list and the theme, each with a strict schema; any other field is refused. The whole merged document is validated again before every write. Writes carry the expected revision, so a stale write is refused, and save-and-publish is one locked transaction.
- **Stored data is never silently lost:** a draft holding blocks or a theme the editor can't reproduce exactly is protected. Every write to it is refused, with nothing changed, until the owner explicitly replaces it.
- **Links** accept only `http:` and `https:` destinations (plus `mailto:` in Markdown), and refuse other schemes, protocol-relative and root-relative forms, credentials, control characters, single-label hosts and URLs over 2048 characters. Links are rendered with `rel="noopener nofollow ugc"`.
- **No server-side fetching:** the server never fetches link destinations, avatars, previews or embed metadata, so content creates no server-side request forgery surface.
- **Rendering:** text is rendered as React nodes, with no `dangerouslySetInnerHTML`. Themes are built only from validated colors, bounded numbers and lookup tables, never from CSS text. Publishing a theme below WCAG AA contrast is refused.
- **Locked links:** the public page gets a locked link's title, description, thumbnail or icon, kind of lock, age and note, never its address, code or password; `/go` answers 404 for it. `POST /api/unlock` gives the address for a right answer, to same-origin JSON only. Codes and passwords are compared on the server in constant time, and answers and dates of birth aren't stored or logged.
  - **Limits:** 10 wrong answers per link from one trusted client address, 20 from one IPv6 /48 site and 150 from everyone together, in 15 minutes. A sender over its own limit doesn't count toward the shared one. Their records key senders by an HMAC, hold only a count and a time, and are deleted by a later attempt.
  - **Accepted:** codes and passwords are shared by all visitors and stored readably in the profile, so anyone who can read the database or a backup can read them. With `TRUST_PROXY=true`, about 15 IPv4 addresses, or 8 IPv6 /48 sites, together can close one link's lock for the rest of the 15 minutes. With `false`, the limits per address don't apply, so one client can close it alone with 150 wrong answers. The date of birth isn't verified. Someone who opens a link can pass its address on.
- **Prioritized links** send visitors of a profile straight to the address its owner chose. The address comes only from the published profile, never from the request; unpublishing or banning stops it at once.
- **Rules by location** read the visitor's country from one request header, named by the operator in `COUNTRY_HEADER`. While that is empty, the default, no header is read. Only one exact, known country code counts; anything else is an unknown country. The country is used to answer the request and is never stored, logged or added to analytics. Whoever can set the header chooses their country, so the proxy must overwrite it ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#country_header)). Rules personalize a page and protect nothing: they aren't access control or a legal geographic block.
- **Follower totals** are typed in by the owner and not checked; the page shows the month of the count beside it.
- **Contact cards** escape text and fold lines so stored text can't add a property, and email and phone links are built from re-checked values so no header can be added.
- **Video and music players** accept only exact provider link forms. Nothing contacts a provider until the visitor presses Load. The player then runs in a sandboxed iframe that never gets autoplay or top-level navigation. After Load, the provider sees the visitor's IP address and user agent and may set its own cookies; the operator is responsible for any notices that requires.

### Uploaded media

- Uploads require a session and a same-origin request. Every library read and delete is scoped to the owner.
- **Bounded intake:** a durable hourly attempt counter and the per-user quota are checked before the body is read. The body is streamed to a private temporary file and cancelled the moment it passes 5 MiB, with a 30-second deadline. Temporary files are removed on every path.
- **Content, not names:** the declared type and file extension are ignored. A structural check refuses SVG, HTML, archives, animated PNG and data appended after the image. An image is at most 8192 pixels per side and at most 40 megapixels, must decode fully without warnings, and is re-encoded to WebP with all metadata (EXIF, GPS, ICC, XMP) removed. The original is never stored.
- **Animations** (GIF and animated WebP) are checked frame by frame before decoding: at most 150 frames, and 25 megapixels over all of them. The finished file plays once, lasts at most 5 seconds and is at most 5 MiB; the time and the loop count are read back from that file. A still first frame is stored with it, and counts toward the quota. Visitors who ask for reduced motion get only the still.
- **Pasted and dropped files** go through the same upload. A pasted or dropped web address is never fetched. **Design in Canva** is an ordinary link to another site: none of Canva's code is loaded, and nothing is sent to it.
- **Abuse limits:** at most two decodes run at once, with a short queue, plus decoder and response timeouts.
- **Storage:** files have server-generated names only. Paths are contained by resolving them, never by prefix; symbolic links and junctions are refused; files are created exclusively with private permissions and never overwritten.
- **Serving:** a file, or with `?still=1` an animation's still first frame, is served only while its database record exists, as `image/webp` with `nosniff`, a sandbox Content-Security-Policy, same-origin resource policy, `noindex` and no cookies.
- **Accepted:** media URLs are unguessable but not secret. Anyone with the URL of an image, including one used only in a draft, can view it, and deleting it can't recall copies already cached elsewhere.

### Analytics

- **Stored per event:** the profile, the event type, the block for a click, the time, a device category, the referrer's hostname only, an allowlisted source (a QR code, or a link copied from the editor), and a visitor hash or nothing.
- **Never stored or logged:** IP addresses, user agents, full referrer URLs, request headers or cookies.
- **Visitor hashes** are SHA-256 hashes of a random daily salt, the trusted client address, a coarse browser class and the profile. They're made only when `TRUST_PROXY=true`. Salts never leave the database, and the purge deletes them after a day. Hashes are pseudonymous, not anonymous: someone with database access and a candidate address could test a hash until its salt is deleted.
- **No cookies or client identifiers** are set or read by the view beacon or the click redirect. The only cookie a visitor can get is the one that opens their own [conversations](#messages-from-visitors). A profile's page reads it only to offer them that conversation, and analytics doesn't use it.
- **The click redirect** never takes a destination from the request, so it isn't an open redirect. Only GET records a click.
- **Abuse limits:** per visitor, per profile and installation-wide, per minute. Bot filtering is pattern-based and not exhaustive, so counts are traffic estimates.
- **Only the profile's owner** can see its analytics. Administrators can't see other users' analytics.

### Subscribers (Subscribe block and business card)

- **Stored per contact:** the profile, the email address, pending or confirmed, the consent wording shown, where they signed up (the block, or the business card), and the sign-up and confirmation times. Business card sign-ups also store the name the visitor gave and, if they chose, a phone number (canonical digits, not verified) and a note. The owner sees these only after the visitor confirms; until then the Audience page shows a sign-up as Pending with its email address masked (`v•••@example.com`), because anyone could have typed it and the visitor hasn't agreed to share it yet. The confirmation email lists what is being shared (a name, a phone number, a note) without their values, so the form can't be used to send someone else's words or number to an arbitrary inbox. A later sign-up with the same address before confirmation replaces the pending details and invalidates the earlier confirm and remove links once its own email is accepted for delivery; until then, or if delivery fails or the address is over its email quota, the earlier link keeps working and still confirms exactly what its email offered (if switching to the new link fails twice after its email went out, the new email's link doesn't work and the earlier one still does); the confirm page shows the details it would share (page, name, phone, note) before the visitor confirms. No IP address or user agent.
- **Business card sign-ups** use the same endpoint, rules and limits as Subscribe blocks, while the card's share-back switch is on. The form appears only to visitors who opened the page from the card's QR link; that is a convenience, not access control.
- **Double opt-in:** confirm and remove links carry a random token in the URL fragment, as reset links do, and act only after a click, so a mail scanner opening the link changes nothing. Only SHA-256 hashes of the tokens are stored. A confirm link works for 48 hours after its email was sent. An unconfirmed sign-up stays on the owner's list, as Pending, until 48 hours after the latest sign-up for that address on that page, and is then deleted at the next sign-up to any profile, or with its profile.
- **Verified owners only:** a profile collects sign-ups only while its owner's email address is verified. A verified mailbox is cheap, so this isn't what stops abuse: the per-owner and per-recipient limits below bound the confirmation emails, and the emails carry no free text the owner or the visitor typed. The subject is fixed; the body names the page by its address (`host/handle`, where the handle is at most 30 characters of `a-z`, `0-9`, `_` and `-`), not by its display name or the card's name, and lists what a card sign-up shares (a name, a phone number, a note) without their values. The confirm page shows the values before the visitor confirms.
- **No subscriber enumeration:** the sign-up endpoint accepts only same-origin JSON and gives the same response whether the address is new, pending or already confirmed. Confirmed addresses get no further email.
- **Abuse limits:** fixed windows, counted from the first attempt. Per hour: 10 per trusted client address (an IPv6 client is its /64), 20 per IPv6 /48 site, 60 per profile, 60 per owner across all their profiles (200 per day, of which one sender, an IPv4 address or an IPv6 /48, can use 20), and 600 for the installation; these answer 429 alike for every address. Senders not seen in the last hour (a new IPv4 address or IPv6 /48; new /64s inside a known /48 don't count) also share an installation-wide budget of 2,000 an hour, which bounds how many limit records can be added; filling it takes about 2,000 IPv4 addresses or /48s and closes sign-ups for new senders until the hour is over. While the installation-wide limit is full, nothing else is counted. Shared limits can be filled by others: someone with enough addresses can close an owner's sign-ups for the rest of the hour or day, or, with ten sign-ups in a day, stop one address from getting confirmation emails until its day is over. That costs availability of sign-ups only, never data. After them, a silent limit of three confirmation emails per recipient per hour and ten per day, across all profiles. Known aliases of one inbox share it: `+tag`s at any provider, and for Gmail also dots and `googlemail.com` (the address is still stored and sent as typed). Other aliases, such as a provider's separate alias addresses or a catch-all domain, count as different addresses, so the limit bounds emails per address, not per person. An email the mail server refuses (an SMTP 4xx or 5xx reply, or a DNS, STARTTLS, login or recipient failure before the message is sent) gives its quota back; a timeout, a dropped connection or a TLS failure on a connection encrypted from the start (`SMTP_SECURE`) keeps it, because the server may already have taken the email. A sign-up that sends nothing because a simultaneous one used the last email of the hour or the day gets back what it counted, in both windows. That refund is best-effort: a unit whose refund fails (the failure is logged), or that a restart interrupts before the refund runs, stays used until its window ends; and two simultaneous sign-ups for one address, each filling a different window, can both lose, so neither email is sent although quota remains (the visitor can sign up again). It runs last, so a full shared limit can't reveal which addresses signed up recently, and it counts every sign-up that reaches it, also for an address that is already confirmed and gets no email. Exempting confirmed addresses would let anyone learn, from their own page, whether an address is on another page's list. For the same reason, a sign-up over quota is still recorded as pending, without an email and without changing an earlier pending sign-up's link or anything tied to it (where the visitor signed up, the details, the consent wording, the link's 48 hours). The owner's list shows the latest sign-up's time and source either way, so it looks the same whether or not the address's quota is used up. One trace remains, after confirmation only: a confirmed contact keeps the source, details and consent wording of the link the visitor confirmed, so if a repeat over quota came from the other form, or after the page's or card's name changed, the owner can tell once the visitor confirms that no email went out for that repeat. That needs the inbox holder to confirm an earlier email, and shows only that the address had recently been signed up several times on this installation, on any page. Requests that can't sign anyone up (an unknown or unpublished profile, a hidden block, share-back off, an unverified owner) store no records. The per-client limit needs a trusted client address, so without one (`TRUST_PROXY` off, or no address header) Subscribe blocks take no sign-ups and aren't shown. A honeypot field and the bot filter drop automated sign-ups.
- **Rate-limit records:** the shared rate-limit table keys sign-up attempts by an HMAC (keyed with a sub-key derived from the server secret) of the client address, the /48 site and the email address, never the values themselves. They hold only a count and a time. Once their window (one hour, or a day for the daily limits) has passed, they are deleted the next time a new sender arrives, so cleanup runs no more often than records are added.
- **The card's Save contact download** (`/api/vcard/{profileId}/card`) is public while the owner's switch is on and the profile is live, like a Contact card block; otherwise it is a 404. The contact details aren't put into the page itself.
- **Only the profile's owner** can list, export or delete its contacts, and change or download the business card. The CSV export neutralizes cells a spreadsheet would run as formulas: an apostrophe is added at the start of a cell that begins with `=`, `+`, `-`, `@`, a tab or a carriage return, and after a `;`, carriage return or line feed inside it when one of those characters or a double quote follows, so this holds whether the spreadsheet splits on `,` or `;`. Contacts are deleted with their profile.

### Messages from visitors

- **Double opt-in:** a visitor's first message is stored without being shown to the owner, and reaches them only after the visitor opens the emailed link, sees the message and presses a button. The link carries a random token in the URL fragment, works once and for 48 hours, and only its SHA-256 hash is stored. The email contains nothing the visitor or the owner typed, so the form can't be used to send text to an arbitrary inbox. A message is stored only once the mail server has taken the email, or may have.
- **Same answer for everyone:** the message endpoint accepts only same-origin JSON and answers every accepted request with the same 202, also when the visitor is blocked or messages are off. Only the shared limits answer 429, and none of them depends on the email address. What does depend on it (the block list, the email) runs after the response.
- **Limits:** the same windows as [sign-ups](#subscribers-subscribe-block-and-business-card), counted apart from them, except the three emails an hour and ten a day per recipient, which both share. In a conversation, each side can send 20 messages an hour and 100 a day.
- **Opening a conversation:** its address alone opens nothing. A browser gets access by confirming the first message or by entering a 6-digit code emailed to the visitor. The code works for 15 minutes, only in the browser that asked for it, and for five tries, each counted before the code is compared. A conversation gets at most three codes an hour and ten a day, and one client address (or IPv6 /48) can ask 20 times and try 30 codes an hour. Asking for a code and checking one get the same answer for a conversation that doesn't exist, is closed or has a blocked visitor. Someone who knows a conversation's address can use up its codes for a while, and learns no messages; for an open one they see which page it is with (see "Saved to a device").
- **Cookie:** a browser with access holds one random value in an `HttpOnly`, `SameSite=Lax` cookie (`__Host-` and `Secure` over https) until 30 days after its last visit; the profile's page then offers that browser its open conversation. The database keeps its hash and which conversations it opens. It gives no access to accounts. The visitor can sign the browser out of one conversation at a time; its access to their other conversations stays until it expires.
- **Saved to a device:** browsers fetch a web app manifest without cookies, so a conversation's manifest, and its page's head, name the page and its picture for anyone with the conversation's address. Only the visitor's emails carry that address, and they name the page already. For a page that is no longer published, its handle is shown, as in the emails. An unconfirmed message, a closed conversation or an unknown address gets a plain name and icon. The icon is the page's uploaded profile picture, resized on the server (uploads are already at most 512 pixels) and kept in memory for the last 150 pictures and sizes, and browsers keep it for an hour; a picture on another site is never fetched. Nothing is stored for offline use: the saved app is the same page with the same cookie and access rules.
- **Notifications** say that there is a new message, never what it says. Emails to visitors carry the page's name as the sender's name, marked "via" the site's name, only to addresses their holder has confirmed.
- **Only the profile's owner** can list, read, answer, star, block or delete a profile's conversations. Every query is scoped to the owner.
- **Content** is shown as plain text: no markup, and addresses aren't links. Control characters are refused, and the characters that can reverse how the text around them reads (Unicode's direction embeddings, overrides and isolates) are removed.
- **Stored per conversation:** the profile, the email address, the name if one was given, the messages with their times, and hashes of the browsers that can open it. No IP address or user agent. Messages aren't end-to-end encrypted: whoever can read the database or a backup can read them.
- **Deletion:** either side can delete a conversation for both. It closes 90 days after its last message, stops being shown after a year, and is then deleted by the next new message to any profile or by the [scheduled purge](docs/DEPLOYMENT.md#12-analytics-retention). Deleting a profile deletes its conversations and block list. Backups keep what they contain until they are deleted themselves.

### Account self-service

- **Token transport:** reset and verification links carry their token only in the URL fragment, so it never reaches a request line, an access log, a referrer or a cache, and the page removes it from history at once. Endpoints that would accept a token in the URL answer 404, in every spelling.
- **Lifetimes:** reset tokens last one hour and work once; using one revokes every session. Verification tokens last one hour.
- **No account enumeration:** reset and resend requests get the same response for every address, and mail delivery runs after the response, so it can't change its timing.
- **Account deletion** needs the current password and a typed confirmation phrase, and administrators must be demoted first. Password changes need the current password and sign out other devices by default.
- **Logs** record only an error code for delivery failures, never recipients, links or tokens.

### Administration

- Every administrative read and write re-reads the actor's role and ban state from the database. Hidden controls are a convenience, never the control.
- A management request checks the actor before revealing anything about the target, so an unauthorized user can't use the response to tell whether an account exists.
- Every successful change writes exactly one audit entry, atomically with it, and refused or no-op requests write none. The audit display shows only allowlisted fields.
- The feedback address shown on dashboard pages accepts only an `https:` address, or `mailto:` with one email address and nothing after it. Its link sends no referrer.
- The status page shows a fixed vocabulary and validated numbers: no URLs, paths, hosts, credentials or error text.

### Secrets and configuration

- Environment files are never committed; only `web/.env.example`, with placeholders, is tracked. Secrets are validated at runtime and never sent to the browser. The logger redacts password, token, cookie and authorization fields.
- A production server refuses to start with an unsafe configuration ([docs/CONFIGURATION.md](docs/CONFIGURATION.md#start-up-validation)).
- The image build has no environment, no secrets and no network during `next build`.

### Container and deployment

- **Image:** pinned Node.js and PostgreSQL base images. The app runs as uid 1000 with root-owned, read-only application files. npm and other package managers are removed, and the image contains no tests, environment files, keys or development dependencies.
- **Runtime:** a read-only root filesystem, no shared memory, exactly three writable paths, all capabilities dropped, `no-new-privileges`, and bounded processes, memory and CPU.
- **Network:** PostgreSQL has no published port and is on an internal network (on Coolify, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#1-what-runs)). The app publishes no host port; only the reverse proxy reaches it.
- **Backups** contain password hashes, sessions and personal data. They're written with private permissions and must be encrypted and copied off the host. Restore treats every backup as untrusted input, verifies it before any change, and starts the app only after the database and media agree ([docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md#5-restore)).

### Known limitations

- Browser tests cover one engine (Chromium) at one desktop and one phone size. There's no automated screen-reader or full WCAG audit.
- With `TRUST_PROXY=false`, one client can use up an authentication endpoint's limit, the analytics ingestion budget, or a locked link's answers, for everyone, and visitor counts are unavailable.
- Email queued just before the server stops can be lost, and an account audit entry can be lost if the server crashes between the account change and the audit write.
- Email addresses and phone numbers that owners publish are readable by anyone, including scrapers.
- Link blocks may point at any http or https host the owner chooses, including private addresses. Visitors' browsers follow them; the server never does.
- Theme contrast checks don't model blur effects. Over background images, contrast is checked conservatively without analysing the image.
- Audit entries are kept indefinitely, and administrators can see every account's email address.
- Uploaded media is stored locally, so only one app replica is supported.
- Images are decoded natively by libvips. Re-encoding and the size limits reduce the impact of a decoder bug but can't remove it, so keep sharp and libvips updated. sharp's timeout isn't enforced inside its metadata call, so a stuck call keeps its decode slot.
- Email-address changes, session lists, two-factor authentication, invitations and administrator-initiated account deletion aren't implemented.
