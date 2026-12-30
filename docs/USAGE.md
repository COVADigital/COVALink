# Using COVALink

This guide is for people who use a COVALink installation: profile owners, and the administrators who run it. To install COVALink, see [DEPLOYMENT.md](DEPLOYMENT.md).

## Accounts

- **Signing up:** open `/register`. It's available only when an administrator has enabled public sign-up. If the installation requires email verification, confirm your address with the link sent to you before signing in; `/login` offers to resend it.
- **Signing in and out:** `/login`. Sessions last 30 days. Signing out ends the session on that device. With [two-step sign-in](#two-step-sign-in) on, you also enter a code.
- **Forgotten password:** `/forgot-password` sends a reset link that works once, within an hour. The page shows the same message whether or not the address has an account. If the installation has no email delivery, it tells you to ask an administrator: the super administrator can make a reset link for you. A new password doesn't turn off two-step sign-in.
- **Your account page** (`/dashboard/account`): change your display name or password. Changing the password signs out your other devices unless you choose otherwise. You can also delete your account here, which needs your password and a typed confirmation, and removes your profiles and uploaded images. Administrators can't delete their own account until they're demoted.

### Two-step sign-in

Under **Security** on your account page you can ask for a code after your password. It's off until you turn it on, and you use one method at a time:

- **Authenticator app** (the safer choice): scan the QR code with an app such as Google Authenticator, 1Password or Bitwarden, or type the key, then enter the code it shows. You then get 10 **backup codes**. Each signs you in once if you lose your phone. They're shown only that once, so save them somewhere other than your phone.
- **Codes by email:** you get a code by email each time. It works for 10 minutes. Available only when the installation can send email.

Turning it on or off, or changing the method, signs out your other devices. Changes need your password, and a current code or backup code while it's on.

- **Don't ask on this device for 30 days** skips the code in that browser. The 30 days start again each time you sign in there. **Forget all** under **Trusted devices** ends it everywhere, and so does changing or resetting your password.
- **Lost your phone and your backup codes?** Ask the super administrator to turn two-step sign-in off for you.
- **Connected AI apps** keep working when you turn it on. Connecting a new one asks for your code if you have to sign in for it.

### Connected apps

If the administrator has allowed it, you can let your own AI app read your profiles, so it can suggest improvements using what is really on your page. It can only read: you make the changes in the editor.

1. On your account page, under **Connected apps**, copy the address. It's the site's address followed by `/api/mcp`.
2. Add it to your AI app as a remote (HTTP) MCP server and choose to sign in. Your app's own help says where. The app must be able to register itself with the site when it connects; there is no key or password to paste.
3. Your browser opens this site. Sign in, tick the profiles the app may read and press **Allow**. Allow it only if you just started this from your own app.

- **Desktop and terminal apps** work best. Not every chat app or chat website can add a server this way.
- **What it reads:** the drafts, including hidden and archived blocks, and click totals of the profiles you ticked. It doesn't get lock codes, locked content, or the addresses and numbers of your email, phone and contact blocks, but it does read anything you typed into a title or text. What it reads is sent to the company that runs the app.
- **Your account page** lists each app with its profiles and when it was last used. **Change profiles** and **Disconnect** work at once.
- **Signing out or changing your password doesn't disconnect an app.** Resetting a forgotten password disconnects them all. An app you don't use for 30 days has to be allowed again.
- If connecting is refused because of too many attempts, wait a minute and try again.

## Dashboard theme

Choose **System**, **Light** or **Dark** for the dashboard and administration pages in the account menu (your profile's name at the top of the page or the sidebar). The choice is stored in a cookie on that device, so it isn't shared between your devices. Public profiles and the sign-in pages are not affected. On a self-hosted installation served over plain HTTP the browser doesn't keep the cookie, so the choice falls back to System.

## Home

The dashboard opens on **Home**, which shows the profile you're working on:

- **Your page:** a card with its image, its name and how many links it has. Choose the card to edit the page, or the share button for its address, its QR code and places to post it.
- **In the last week:** where most of your views came from, views and clicks by day, and the links clicked most. **Last 7 days** opens Insights. If the administrator keeps analytics for less than a week, it covers the days that are kept.
- **Your setup checklist:** what a new page still needs, from a bio to publishing, and what the page is for, which only decides what is suggested to you. It follows your saved draft. **Skip** hides a step in this browser only, and the checklist goes away when nothing is left.

The account menu, at the top, switches between your profiles. On a phone, the main pages are at the bottom of the screen and the rest are under **More**, a page that lists your messages, your shop, the tools, your account and, for administrators, administration. It can be opened on a larger screen too, at `/dashboard/more`.

## Profiles

Each account can have several profiles, up to the limit the administrator sets (five by default). Each profile has a **handle**, and its public page is `https://<domain>/<handle>`.

Open **Profiles** in the dashboard to create a profile and to see them all.

### Editing and publishing

The editor has four sections, **Content**, **Header**, **Design** and **Settings**, with a live preview beside them, and **Enhance**, which suggests improvements (see below).

The button with a screen icon beside the preview (next to **View as** on a smaller screen) chooses how wide the preview lays your page out: **Phone**, **Tablet** or **Computer**. It changes only what the preview looks like, never which links show or what is saved. Choosing a **Device** under **View as** also switches to that size. On screens wide enough for it, your public page is a rounded column over a darkened copy of its own background, or of the large photo at its top (the **Hero** and **Banner** header layouts, on a plain or gradient background); on a phone it fills the screen.

- **Save draft** keeps your changes in the profile's **draft**. Visitors never see the draft.
- A draft doesn't have to be finished to be saved. Missing or invalid details (an empty name, a link without a valid address, an image background with no image chosen) are saved as you typed them and marked **Saved · needs attention**, with each problem shown on its field. They are still there when you come back.
- **Publish** saves the draft and makes it the public page. Publishing waits until every highlighted problem is fixed, and is refused if the theme doesn't have enough contrast to be readable. Until then your public page stays as it was.
- **Discard changes** returns the draft to the published version.
- **Unpublish** takes the public page offline without deleting anything.
- If the same profile is open in two places, saving an older copy is refused rather than overwriting newer changes. Reload to get the current version.

**Header** and **Design** have **Undo** and **Redo** for the look of your page. **Cancel** puts both sections back to how you last saved them; it doesn't touch your links or most settings. **Settings** is described [below](#settings).

### Settings

- **UTM parameters** (under **Analytics**, off until you turn it on) adds `utm_source`, `utm_medium=social` and `utm_campaign` to the address a visitor arrives at, so your own website's analytics can tell visits from your page. Google Analytics counts them as social traffic.
  - The source is this site's address, and the campaign is the title of the link or product, or the description of a linked picture (a locked picture is always "Locked picture"). They say nothing about the visitor. The other website gets the normal title even if a rule showed another one, and also from a page or link that is locked, once a visitor has opened it. Google Analytics may count a title with a word starting with "shop" as shopping instead.
  - Links, linked pictures and products get them. Social icons, pre-saves, links inside a text, players, the media kit and short links don't.
  - An address that already has UTM parameters keeps its own, and most signed addresses, such as time-limited downloads, are left alone. If another website doesn't open with them, turn the setting off.
- **Communication:** the same **Subscribe button** switch as in **Header**, and the ways to your emails about [new subscribers](#audience) and your message settings.
- **Visibility and access** puts a screen in front of your whole page. It shows your picture, name and message; everything else, with your shop and media kit, waits behind it, also for you.
  - **Sensitive content warning** asks visitors to press **Continue** first, with the label 18+, 21+, 25+ or Sensitive content. It is a notice, not proof of age, and the site's own rules still apply.
  - **Lock your page** asks for a code of 6 to 8 digits or a password of at least 8 characters, with a message of up to 200 characters if you like. You can use both together.
  - The page then stays open in that browser for 30 days. Publishing another code, password, label or kind of lock closes it for everyone again.
  - Everyone you give the code to shares it, and it is stored so that you can read it here: never use a password you have elsewhere. Someone who keeps guessing can shut new visitors out for a while, and 8 digits are much harder to guess than 6.
  - Search engines aren't shown the page, though they may keep an older copy for a while. Pictures still open for anyone who has their address, and short links still lead where they did.
  - If the setting can't be read, for example after an update was undone, nobody can open the page until you set it again or remove it and publish.
- **Hide from search engines** asks search engines not to list your page. The page still works for anyone who has its address.
- **Page title** and **Description** are what search engines and link previews show. Without a title they use your page's name. Without a description they use your bio, then your About text.
- **Share picture** is shown large when someone shares your page's address. Choose one of your uploaded images; 1200 × 630 pixels fits best. Without one, link previews show your profile picture.
- **In search results** and **When shared** are examples made from your draft. Search engines and apps decide themselves what they show, and may keep an older version for a while.
- **About this account** is your own text, up to 60 words, shown first in the pop-up in your page's [footer](#footer-links). **Show About this account** turns the pop-up on or off; while it's off, your text isn't on your public page at all.
- **This page is about** a person or a business. It starts as a person. Your page tells search engines this, with its name, picture, text and the addresses of your visible social icons (but no WhatsApp, Signal, Viber or Telegram phone links, and no address with an email address in it). Visitors don't see it, and a page hidden from search engines doesn't have it.
- **Discoverability strength** counts five things that help people find you: a profile picture, a bio, an About text, a social account and three links. It says nothing about your place in search results. Choose a step to go to where it's done.
- **Address & name** and **Delete profile** are at the end.

Everything above **Address & name** is part of your draft, so visitors and search engines get it when you publish.

### Header

**Header** holds your profile image, title and bio, and how they're arranged:

| Layout | What visitors see |
|---|---|
| Classic | Your image in a circle, a rounded square or a square (set it under **Design**, **Layout**), with the title below |
| Hero | Your image across the top of the page, fading into the background |
| Banner | A wide image at the top, with your profile image over its lower edge |
| Cutout | Your title at the top with your image below it, best with a picture on a transparent background |
| Shape | Your image cut to one of five shapes |

- Hero, Cutout and Shape are made from your profile image, so they ask for one first. Until there is one, and until a Banner has its image, visitors see the Classic layout.
- These three draw the image large. An uploaded profile image is kept at up to 1080 pixels on its shorter side, enough for them. An animation that would be over 5 MB at that size is kept smaller. If yours is too small, the panel says so. An image added in an earlier version may have been shrunk; if your original is larger, upload it again.
- **Match the page to this photo** suggests a background in a color from your photo, with text and buttons that stay readable. Nothing changes until you accept, and **Undo** takes it back.
- **Title style** shows the title as text, or an uploaded logo in its place. Screen readers and search engines still get the title.
- **Subscribe button** puts a Subscribe button at the top right of your page, beside the share button. It's off until you turn it on. It opens the same sign-up as a [Subscribe block](#audience) and needs the same things, which the panel lists if one is missing.
- **Alternative title font** gives the title a font of its own. **Title color** has a color picker, also by keyboard, with the colors your page already uses.

### Enhance

**Enhance**, below **Design** in the editor's rail (at the end of the section tabs on a phone), looks at your page and suggests improvements and four looks to choose from. Each tip has a switch, or a button to choose a picture. The preview beside them shows your choices together, and changes as you switch them. The tips are worked out from your own page by fixed rules: nothing is sent to another service, and no AI is used.

| Tip | Shown when | What it does |
|---|---|---|
| Use a better photo | Your uploaded photo is blurry, very dark, or under 1080 × 1080 pixels with the Hero or Classic layout | Lets you choose or upload another one; the tip says what is wrong and how large yours is |
| Use a Hero profile image | You have an uploaded photo and the Classic layout | Switches the header to Hero. It starts switched off while your photo is too small to look sharp there |
| Match your colors to your photo | You have an uploaded photo | Offers up to three colors from it as the background, with text and buttons recolored to stay readable |
| Make everything easy to read | Text, a button or the accent color doesn't stand out enough from what is behind it | Recolors text and buttons to suit your background |
| Use a clearer text font | Your text uses a font made for headlines | Changes the text font to Lora and leaves the title font alone |
| Use larger text | Your text size is small | Sets it to medium |
| Add a picture to your top link | No link has a picture | Lets you choose or upload one |
| Use a better link picture | A link's picture is blurry, or under 600 pixels wide in a featured card | Lets you choose or upload another one |
| Animate your top link | Nothing on the page is animated | Gives the first link a short pulse |
| Feature your most-clicked link | A link has a thumbnail and none is featured | Shows the most-clicked of those links as a large picture card |
| Give links clear titles | A link's title is just its web address | Names it after the site, such as "Instagram"; **Review changes** lets you keep or skip each one |
| Add a bio | Your bio is empty | Lets you write one in the tip |
| Add link icons | A link has no thumbnail or icon | Picks an icon by the kind of site, such as a music note for Spotify |

**Looks for you** offers four ready-made looks for your page, with **Show more** for others and **Keep my look** chosen to begin with. A look changes the background, colors, buttons and fonts, and keeps your layout, header, profile image and text size. They are ranked by a fixed score from the colors and brightness of your uploaded photo, what the page is for (your answer, or else what your links and blocks suggest), and how easy each is to read. The line under a look says why it was picked. A look brings its own background, so it replaces the tips for colors and the text font while it is chosen. Choosing another photo works the looks out again. Your pictures are read in your own browser for this.

**Apply tips** (**Apply look** or **Apply changes** when there are no tips) puts the look you chose, the switched-on tips and the chosen suggestions into your draft, where you can still change or undo them. Save the draft to keep them, and publish to put them on your page. Closing Enhance without applying changes nothing.

**What to add next**, at the top of the tips, suggests up to three things for your kind of page. Choose what the page is for (music, a shop, a restaurant and so on), then what matters most to you, such as getting bookings. If your links make it fairly clear, Enhance asks instead, for example "This looks like a music page. Is that right?", and keeps nothing unless you choose **Yes**. Without an answer the suggestions are general ones.

- Each suggestion adds a block or moves one to the top. A new block is empty apart from a title, and **Apply tips** opens it for you to fill in; COVALink doesn't write prices, reviews or qualifications for you. **Undo**, shown for a few seconds afterwards, takes the added and moved blocks back.
- What your page already has isn't suggested. Enhance looks at the kinds of block, your social icons, the sites your links go to and the words in their titles, in English only. It doesn't read your bio, so a suggestion can miss something you have.
- Your answer is saved at once, without **Save draft**. Only you see it, and it isn't part of your public page. Choose **Not set** to clear it.
- It also decides which blocks come first under **Suggested** in the **Add** window, and which looks suit your page.

### Blocks

The **Content** section lists the page's blocks in order. **Add** opens everything you can add; paste an address there and press Enter to add it as a link. Choose a block to change its settings.

- **Show total followers,** under the social icons at the top of the list, adds a line such as "12.5K followers · Dec 2026" below your bio. You add up and type the total yourself, with the date you counted it. COVALink doesn't connect to your accounts, check the number or update it.
- **Social icon colors.** Under **Design**, **Buttons**, choose how every social icon is colored: **Auto** (black or white, whichever shows on your buttons, with Facebook and WhatsApp in their own colors; the default), **Brand colors**, **Theme color** (your button text color) or **Custom**. **Outline** adds a thin ring around each icon. To color one icon differently, open it in the **Social icons** pop-up and choose a color; **Reset** takes it back to the page's choice. COVALink warns when an icon has under 3:1 contrast with its button. Some brands allow their logo only in its own colors, black or white, so check a brand's rules before you change them.
- **Order:** drag a block, or use **Move** in its ⋯ menu, which does the same from the keyboard.
- **Hide:** the eye on a block takes it off your page. It stays in the draft.
- **Archive:** sets a block aside. Archived blocks aren't on your page; open the archive at the top of the list to restore one or delete it for good. They count towards the limit of 100 blocks.
- **Several at once:** the checklist button at the top lets you hide, move or archive several blocks together.
- **Product:** a link to an outside store with photos, under **Add** (also as a tile and under **Commerce**). A product added here is shown on your page in its place among your links, and can go into a collection, which draws it in that collection's layout. It is also on your [shop](#shop) page. Switch **Show on my page** off in its settings to keep it on the shop only.
- **Share:** gives the address of one block on your page. Clicks on a link that was opened this way are also counted separately under its **Insights**.

**Sharing by visitors:** your page has a share button at its top right, and each link and contact button has a ⋮ menu. Both offer **Copy link** and places to post it, and nothing is sent anywhere until the visitor picks one. A link shared this way counts like one you share yourself, and opens the address everyone gets, even if a rule showed the visitor another one. For a locked link, only its place on your page is shared, never the address behind it.

| Block | What it shows |
|---|---|
| Link | A button that links to a web address, with an optional description (shown as a second line under the title), thumbnail and featured layout |
| Collection | A titled group of links and songs, shown as a list, a grid, a carousel or a showcase with a large first one |
| Heading | A section heading |
| Text | A paragraph, with Markdown links; or a card with an optional title that opens the full text |
| Divider | A horizontal line |
| Spacer | Empty space of a fixed height |
| Social links | Badges with each platform's logo, linking to your profiles on supported platforms (any https address for Mastodon and Website) |
| Email | A button that opens the visitor's email app, with an optional subject |
| Phone | A button that starts a call |
| Contact card | A button that opens your contact details, with a **Save contact** button that downloads a contact card (vCard); a name or organization, and optionally a job title, email, phone, website and note |
| Image | One of your uploaded images, with alternative text, an optional caption and an optional link |
| Video | A YouTube, Vimeo, Streamable, Loom, Twitch, Kick or Rumble video, clip or channel, or a Dailymotion link (shown as a card with its picture that opens Dailymotion, because Dailymotion's player needs a Dailymotion account) |
| Music | A Spotify, SoundCloud, Deezer, Mixcloud, Apple Music, Apple Podcasts, Audiomack, Bandcamp or TIDAL track, album, playlist, episode or show |
| Music Pre-save | A countdown to your release with pre-save and pre-order buttons, which becomes a music link when the release is out ([Music Pre-save](#music-pre-save)) |
| Subscribe | An email sign-up form with a title, an optional description and a button label ([Audience](#audience)) |
| Message | A button that opens your message form ([Messages](#messages)) |
| Product | A link to an outside store, with photos, shown on your [shop](#shop) page and, if you want, among the other blocks |

**Links** must be `http` or `https` addresses. Addresses without a scheme, such as `example.com`, are saved as `https`.

**A link that can play:** when a link's address is one that a Video or Music block accepts, its settings offer **Turn into a video block** or **Turn into a music block**. Nothing changes until you press it. The player takes the link's place, with its title and with its thumbnail as the cover; a song stays in its collection, and a video, which can't be in one, goes just after it. The link moves to your archive with its click count (restore it there if you want it back), and its shared address stops working. A schedule, rules and an animation carry over. What a player can't keep, such as a lock, a priority, a rule's other address or a description, is named before you choose.

**Collections:** a collection holds links, pre-saves, songs and products; videos stay outside. Drag them in and out, use **Move**, or add a link or song with the collection's **+**. Hiding a collection hides what's in it. Deleting one moves its contents to the archive. In a collection, its layout decides how a song looks:

- **Stack:** every song is **Compact** or **Expanded**, chosen once for the collection under **Song size** (Compact unless you change it).
- **Grid:** square covers with the words below, two across on a phone and three where the page is wide enough.
- **Carousel:** expanded cards that visitors swipe sideways.
- **Showcase:** the first one large, the rest in a grid below.

#### Music Pre-save

Add **Music Pre-save** (under **Suggested** or **Media**). The first step takes a release ID: a Spotify track or album link or URI, a track's ISRC or an album's UPC. You can continue without one. A block needs a title, an artist and a release date, time and time zone.

- **Autofill.** **Look up** (or Enter, or pasting) shows what was found, and nothing changes until you press **Use these details**. A Spotify ID gives the title and cover; a UPC gives the title, artist and date from iTunes, without artwork; an ISRC is kept but not looked up. **Use this date** fills in the date only. A cover you use is copied into your images and counts toward your storage. Lookups are limited to 30 an hour (looking up and then using what was found counts once), and an administrator's `MEDIA_COVER_FETCH=false` turns them off.
- **Release info.** Only the date, time and zone you set here run the countdown; the release ID never does. Everyone sees the change at the same moment, without publishing again.
- **Streaming services.** Reorder rows by dragging or from the keyboard. Each needs an `https` address to be shown, can have another address for after the release, and has a button label. COVALink doesn't save anything to a visitor's account: the button opens the address you gave, from your distributor or the service.
- **On your page.** Before the release the row shows the date and opens a pop-up with the cover, a countdown and your buttons. Your thank-you message appears after a button is pressed; while one is set, the buttons open in a new tab until the release, whatever the page's link setting. At the release the block becomes a music link: the post-release title if you set one, no countdown, "Pre-Save", "Pre-Add" and "Pre-Release" become "Stream", and "Pre-Order" becomes "Buy". The pop-up needs JavaScript. A button saved earlier for a service that is no longer in the list (Qobuz, Anghami, Boomplay or JioSaavn) stays, as **Other** with that name, its address and its clicks.
- **Power-ups** work as for a link, except that **Prioritize** offers **Open on arrival**, which opens the pop-up when a visitor arrives, and a rule can hide the block or change its title but not its addresses. A locked block can't open by itself, and its page holds no service address and no thank-you message; both arrive when a visitor unlocks it, and the buttons ask again after an hour. The post-release title isn't secret.
- **Get Notified** (on the **Release info** tab) adds a button to the pop-up, so visitors can ask for one email when the release is out. Type the **Postal address** those emails show; a PO box works. A postal address doesn't by itself make an email comply with the law where you or your visitors are.
  - **What a visitor does:** enters an address and confirms it from an email. Nothing else is sent until the release. They can also tick a box to join your [Audience](#audience) list; only those people's addresses are shown to you.
  - **When it's sent:** once, soon after the published release date passes, with the block's title of that moment and a button to your page. If you move the date, people wait for the new one. If the server was down, the email still goes out up to 7 days after the release, and not after that.
  - **What stops it:** while the page is unpublished, or the block is hidden, archived or off the schedule, nobody is emailed. Removing the block and publishing deletes everyone waiting. Turning **Get Notified** off only takes the button away: people already waiting still get their email. For a different release, add a new block, because people waiting are told about whatever the block shows then.
  - **What you see:** how many people are waiting, and how many emails were sent, not sent, or may have arrived (the connection broke at the last moment, and those are never sent twice). Unconfirmed sign-ups aren't counted, someone who unsubscribes is no longer counted, and the numbers go 90 days after the emails did.
  - **When the button is missing,** the editor says why. It needs working email, an administrator who has turned release emails on and published the Terms and Privacy pages, your verified email address, a postal address, and a block that stays on the page until the release.
  - **Limits:** these sign-ups share the limits of the [Audience](#audience) forms: 60 an hour for a page, and 60 an hour and 200 a day for all your pages together. The administrator also limits how many release emails go out a day (500 to start with); the rest follow on the next days, within the 7 days.
  - A rule by site, or a prioritized link, can keep the email's button from reaching the block.
- **Insights** shows the total clicks and the clicks on each service.

**Power-ups** are under **Power-ups** when you open a block; for a collection, choose **Power-ups** in its ⋯ menu. They take effect when you publish.

| Power-up | Which blocks | What it does |
|---|---|---|
| **Schedule** | All, collections included | Shows the block only from, until or between times you choose |
| **Rules** | All, collections included | Hide the block from some visitors, or change its title if it has one. Only a link's rule can also change the address. Plain text, dividers, spacers, pictures and social icons can only be hidden |
| **Animate** | Links, pre-saves, text cards, buttons (email, phone, contact card, message), videos, songs, Subscribe forms, social icons, linked pictures and products shown on your page | Plays a short effect when the page opens, never for visitors who ask for reduced motion. **Shimmer** is only for links, pre-saves, text cards and buttons |
| **Prioritize** | Links; pre-saves, text cards, contact cards and products shown on your page | A link: sends every visitor straight to it instead of your page. The others: **Open on arrival** opens the pop-up (never on the Shop page) |
| **Lock** | Links, pre-saves, videos, songs, pictures, text cards and contact cards | Asks for something before the content is shown or the link opens |

Only one item at a time can be animated, and only one prioritized. Songs and videos never open or play by themselves. A collection's schedule and rules apply to everything in it.

- **Rules** look at the visitor's country, the site they come from, their device or their browser's language. **View as** beside the preview shows the result. Rules use what the browser and the server's proxy report, so they tailor the page; they don't keep anything private, and a Location rule isn't a legal block for a country.
  - **Location** is available only when the installation's operator has set it up; otherwise it's shown as unavailable, with the reason. A visitor's country isn't always known. Then a rule with "is" doesn't fit, and one with "is not" does.
- **Lock** asks for something before a block opens: a code of 6 to 8 digits, a password of at least 8 characters, a date of birth, a confirmation that the content is sensitive, or an email address (**Email and name**, below). You make up the code or password and share it yourself, for example in a newsletter, in a private group or at a show: COVALink sends it to no one, and visitors can't ask for it on your page. Until then, the page shows a locked link's title, description and thumbnail, but doesn't contain the address.
  - A locked video, song, picture or text card shows only its title (or "Locked video", "Locked song", "Locked picture" or "Locked text"), and a locked contact card its button label. No cover, service name, description, caption, size or address is in the page, or in the media kit.
  - An unlock lasts for the page view or about an hour, then the next press asks again. A player still waits for the visitor to press play.
  - **Email and name:** the visitor enters an email address (and a name, which you can make **Required**, **Optional** or **Don't ask**), then opens the link in the email and presses **Confirm and open**. That adds them to your [Audience](#audience) list, and the form says so. They land on your page with the block unlocked; a link set to open in a new tab shows **Open link** first. After a reload they ask for a new email. Someone already on your list gets an email that opens the block and changes nothing. It needs what Subscribe needs; while something is missing, the block isn't on your page and the editor says why. A rule that hides the block from everyone except one site can't be used with it, and other rules by site see no site once a visitor comes back. One address gets at most three such emails an hour and ten a day.
  - A text card must stay a card while it is locked. Your business card's own contact details aren't locked by a contact card block.

**What a lock does and doesn't do:** it keeps the content off your page for people who haven't unlocked it. Once someone has, they can pass on what they saw, so protect the destination itself if it matters. A picture's file isn't locked: anyone with its direct address can still open it, including someone who saw it before you locked it. A video or song stays public on its provider. Only codes and passwords limit wrong answers, because a date of birth and a sensitive-content confirmation aren't secrets. The code or password is shared with your visitors and stored readably, because the editor shows it to you: never reuse a real password. The date of birth isn't verified and isn't stored. After 10 wrong answers from one visitor (when the installation can tell visitors apart), or 150 for one block from everyone together, a code or password lock refuses answers for up to 15 minutes. The limit is counted per block, so use a different code for each.

**Featured links** need a thumbnail. On their own they show it as a picture inset in the card, with the title and description under it.

**Text cards:** a new Text block has **Show as card** on. The card shows its optional **Title** and the first lines of the text; pressing it opens the full text in a pop-up. Text blocks made before this option stay plain paragraphs until you turn it on. The card shows the text without its links; the pop-up keeps them.

**Contact card:** the button opens a pop-up with the details you entered, and **Save contact** in it downloads the card. The email, phone, website and note in a contact block are visible to anyone who views the page, because the page itself carries them. Without JavaScript the button downloads the card directly.

**Social row and tabs:** when your first block is the social links and your shop is on, the social links appear above the **Home | Shop** switch.

**Images:** describe each image for people using screen readers, or mark it as decorative. A decorative image has no description and can't be a link.

**Video and music:** paste the link to the video or track from the provider's site; embed codes aren't accepted. Nothing is loaded from the provider until the visitor presses play, and then the provider can collect data about that visitor. The editor preview never loads the player. **Show title** is on to start with; switch it off to leave the title off the card, while search engines and screen readers still get it (the pop-up always shows it). Before the page is interactive, or without JavaScript, the card is a link to the provider.

- **A video** shows its picture in a wide frame, cropped to fit where its shape differs and with nothing drawn over it, with a play button, the title, the service's logo and the share menu below it. Pressing the picture or the button puts the player where the picture was. A Dailymotion link opens Dailymotion instead.
- **A song** shows its square cover with nothing drawn over it, its title and the service's logo. You can add a **Line under the title** (such as "Single • 2026") and switch on a **NEW tag**. Pressing anywhere on the card opens the player in a pop-up with an **Open on** button.
- **Song size:** a song on its own is **Compact** (a thin row) or **Expanded** (a taller card with a large cover and "Play on" the service). New songs start compact; songs added before this choice existed stay expanded.

**Covers for video and music:** when you save a block with a new link, COVALink asks the provider (YouTube, Vimeo, Dailymotion, Streamable, Loom, Twitch, Kick, Rumble, Spotify, SoundCloud, Mixcloud, Apple Music, Apple Podcasts, Audiomack, Bandcamp or TIDAL) for its cover picture and keeps a copy in your own images, where it counts toward your storage. Lookups are limited to 20 an hour for each account. Visitors only ever see that copy, so a page never contacts a provider for a picture. A link is looked up once, not on every save; one that failed for a temporary reason is tried again on a later save. If the provider has no picture or can't be reached, the card shows a plain background. Twitch and Kick give a picture only for a channel (its profile picture), not for a video or clip. For Bandcamp and Rumble, COVALink also asks the provider for the player's id when you save; if that fails for a temporary reason it is tried again on a later save, and if the id can't be read, the card is a plain link to the provider instead of a player until you change the link. Deezer's terms don't allow keeping copies of its covers, so none is fetched for a Deezer link: the card shows a music icon unless you choose a picture of your own. Dailymotion shows as a link card with its picture, because its player needs a Dailymotion account. Bandcamp pages on an artist's own domain can't be used, only `name.bandcamp.com` addresses. To use a picture of your own, choose one under **Cover picture**; it always wins. A copied cover is removed when you change the link or delete the block (once your published page no longer uses it). An administrator can turn the lookups off with `MEDIA_COVER_FETCH=false`; Bandcamp and Rumble blocks then show as plain links, because their player needs the same lookup. One save looks up at most four; if some are left, the editor says how many and Save stays on, so saving again fetches them. If your image storage is full, the editor says how many covers were not added, and they are fetched the next time you save a change after freeing some space.

### Appearance

Choose one of ten preset themes (Minimal, Midnight, Editorial, Creator, Portfolio, Neon, Soft Gradient, Business, Music and Glass), then adjust colors, the background (a solid color, a gradient or one of your uploaded images, with an overlay), button style and shape, and fonts. Fonts are served from the installation itself, not from a third party.

Publishing is refused if text or buttons would fall below the WCAG AA contrast ratio (4.5:1 for text, 3:1 for outlines and accents). You can save a draft with low contrast while you work on it.

A theme the editor can't reproduce exactly, such as one created by an older version, is shown as locked. It's kept unchanged until you deliberately replace it with a preset.

### Images

Upload avatars, background images, link thumbnails and images for image blocks from the editor: choose a file, paste a copied image, or drop a file on the upload area. To paste by keyboard, go to the upload button and press Ctrl+V (Cmd+V on a Mac). You can upload JPEG, PNG, WebP and GIF images of up to 5 MiB and 8192 pixels on each side. Every image is converted to WebP and resized, and all metadata, including location data, is removed. The administrator sets how much storage and how many uploads per hour each account gets.

**Animations:** a GIF or an animated WebP can have up to 150 frames, 25 megapixels over all of them (for example 100 frames of 500 × 500), and last up to 5 seconds; animated PNG isn't supported. It plays once when the page opens and then stops. Visitors who ask for reduced motion see its first frame instead. Page backgrounds and link previews on other sites always use the first frame. An animation takes a little more storage, because that first frame is stored too.

**Design in Canva** opens Canva in a new tab and shows how to bring your design back: download it there as a PNG or GIF, then upload it here. COVALink isn't connected to Canva, so you need your own Canva account.

An image can't be deleted while any of your profiles, draft or published, still uses it. Image addresses are hard to guess but not secret: anyone with an image's address can view it.

**On a computer,** the public page shows a small QR code in the corner so a visitor can open it on their phone. Phones and the editor preview don't show it. Scans are counted under the QR source.

## Insights and QR codes

Each profile has an **Insights** page, visible only to you. The button at the top right sets the period for all of it: the last 7, 28, 90 or 365 days, every day still kept (**All kept**), or two days you pick in the calendar (**Custom range**). The **i** button beside it explains each number.

- **Views, clicks and new contacts,** with the change from the same number of days just before. Nothing is shown beside a number when there is nothing to compare it with.
- **Page activity** opens the numbers by day: total and unique views and clicks, and your click rate, with a table under **The numbers by day**. Unique views and clicks are estimates, shown when visitors can be told apart. Press a name under the chart to hide it. Point at a day to read its numbers, or move to the chart with Tab and use the arrow keys. Periods over three months are drawn by week.
- **Top traffic sources** opens the websites your views came from. The checkboxes choose which of the biggest ones are drawn.
- **Most clicked** opens every link, image, social block, product and other block that was clicked, in order. Presses that belong to no block, such as the share button at the top of your page, are in the totals only.
- **Visitors** opens the devices, an estimate of how many people visited, and how many opened your page with a QR code.
- **Contacts** opens the people who signed up and confirmed, by day, and whether they signed up on your page or with your business card. **See all contacts** opens the Audience page.
- **Short links** shows the clicks on the profile's [short links](#link-shortener) in the period, most clicked first. They're counted apart from your page's views and clicks, because a short link sends people straight to its destination without opening your page.
- **Lifetime totals** count everything that is still kept, whatever the period.

How it counts:

- COVALink doesn't use cookies for analytics and doesn't store visitors' IP addresses.
- **What counts as a click:** anything a visitor presses that does something on your published page.
  - Links, linked images, and each social icon on its own.
  - **Email**, **Phone**, **Contact card** (when the download is sent), **Message** and **Subscribe**, whether they are blocks or the buttons at the top of your page.
  - The **share** button at the top of your page, and a block's ⋮ share menu, each time it's opened.
  - A **Video** or **Music** player: only the press of its play button. Nothing a visitor does inside the player is counted.
  - A product, and **Visit store** in a product's panel.
  - Opening a text card. One that opens by itself on arrival isn't counted.
  - Headings, plain text, dividers, spacers and collections have no count.
  - All of these are included in your click totals and click rate.
- **Where the counts show:** on each row in the editor's **Content** section ("0 clicks" too), in a block's own **Insights** tab (as **Clicks**, **Plays**, **Saves**, **Opens** or, for a Subscribe block, confirmed **Sign-ups**), per icon in a social block, in the numbers beside the buttons under **Header**, and in **Most clicked** here.
- **Not counted:** your own clicks while you're signed in, and anything in the editor's preview: it sends nothing. The same filters as for views apply.
- Your own signed-in visits, bots and link-preview requests aren't counted. Neither are visitors who turned off **Visit statistics** under [**Cookies**](#footer-links), or whose browser sends Global Privacy Control, unless they allowed it on this site. So the numbers are estimates.
- Whether visitor counts are available depends on how the installation is configured.
- Days are in UTC. Old analytics are deleted after the retention period the administrator sets.

The page also offers a **QR code** for the profile, as an SVG download. If you change the profile's handle, download a new code: the old one points to the old address.

## Business card

Each profile has a **Business card** page with a card showing a display name, the profile's address and a QR code. On wide screens your page is shown beside it: the published one, or the draft while nothing is published. The introduction at the top can be closed; your browser remembers that.

- **Style:** pick the display name (up to 60 characters) and one of the background colours. The preview updates as you change them; **Save**, then **Download SVG** to print or share the saved card. The card carries the COVALink mark while the profile's **COVALink footer** switch is on.
- **QR code:** the card's code opens your page with `?src=card`, so these visits appear as "Business card" under **Visitors** on the Insights page. As with the QR code there, a printed card is tied to your handle: if you change the handle, download a new card.
- **When someone scans your card:** two switches add a panel at the top of your page, shown only to visitors who opened it from the card's QR code. Other visits show your normal page, and a reload or a shared link doesn't show the panel again. The card link isn't secret, though: anyone can open your page with it, so treat what you turn on here as public.
  - **Let visitors share their details back** shows a form for their name and email, plus an optional phone number and note. Each person confirms by email and then appears on your Audience page as "Business card"; their name, phone and note show once they've confirmed. The same rules as for Subscribe apply: email must be set up, the server must be able to tell visitors apart, Subscribe blocks must be allowed, and your email address must be verified. The card page says when one of these is missing.
  - **Let visitors save your contact** shows a **Save contact** button that downloads your contact details as a vCard, which the visitor's phone offers to add to their contacts. Turning it on asks for your contact details first (a name or organization, and optionally job title, email, phone and website). While the switch is on, anyone who visits your page can download these details, not only people with the card. **Edit contact details** changes the details without changing the switch, so details saved while it's off stay private.
- Nothing is read from a visitor's phone: they type or autofill the form and choose to send it.

## Link shortener

Each profile has a **Link shortener** page under Tools. A short link is a short address that sends people on to any web page, for a bio, a post, an ad or a flyer.

- **Shorten a link:** paste the destination (an `http` or `https` address) and, if you like, a custom ending such as `summer-sale`: 1 to 40 lowercase letters, numbers and hyphens. Leave the ending empty for a random one. Endings are shared by everyone on the site, so a taken one is refused, as are words the site uses for its own pages (such as `login` or `admin`). A short link can't lead to another short link. The optional label is only for you; name the channel you'll share the link on.
- **Where short links live:** on the site's own address as `https://<site>/s/<ending>`. If the administrator has set up a second, short domain, links use it instead, as `https://<short domain>/<ending>`. The page always shows the right form.
- **Each link** has **Copy**, **QR code** (a preview with **Download SVG**) and a menu with **Edit** (change the destination or label; the ending never changes, so copies you shared keep working), **Archive** (stops it redirecting) and **Restore**. Only an archived link can be deleted. Deleting removes its address, label and counts, and retires its ending for good, so nobody can take over a link you once shared or printed.
- **Clicks** for the last 7 days, 28 days and all time are shown on each link, and on the Insights page. As on your page, only a count per day is kept: no cookies and nothing about the people who click. Your own clicks while signed in, known bots, most link previews and visitors who turned off visit statistics aren't counted. On a separate short domain the browser doesn't send that choice, so only Global Privacy Control counts there. Short-link counts aren't removed by the analytics retention period; deleting the link removes them.
- **Limits:** each account can have up to 500 short links (deleted ones don't count) and make up to 30 an hour (deleted ones still count), so the site's address can't be used to hide large numbers of links.
- Short links don't need a published page. They stop working if your account is disabled, if you delete the profile, or if the administrator turns short links off (they can't be edited then either). Deleting a profile or an account retires its endings too; only the ending itself is kept, not where it led or whose it was.
- **Using bit.ly or another shortener:** COVALink doesn't connect to outside shorteners. If you prefer one, shorten your COVALink page or a COVALink short link with it; its clicks then appear in that service, not here.

## Media kit

Each profile has a **Media kit** page under Tools: one page to send brands, with your reach and your page's numbers.

- **Get started** leads through two steps. **Step 1** adds your numbers for Instagram, TikTok, YouTube or other platforms: followers, and optionally average views and engagement, with the date they were true. Pick your main account, which is shown first. You can skip this step. **Step 2** adds an intro, an optional email for brands (which adds a **Contact me** button), and the period of page numbers to show (the last 28, 90 or 365 days).
- **Your social numbers are yours to give.** Type them in, or add your **profile link** and press **Fill from profile** to copy the follower count shown on your public Instagram, Facebook, Threads, TikTok or Bluesky profile. It's a shortcut: platforms often refuse servers or change their pages, and then you type the number in. Filled numbers can still be changed.
- **Where each number came from is shown** with its date: "Followers read from the linked profile" when it was filled and the number, link and date were left as they were, otherwise "Self-reported". COVALink doesn't check that the linked profile is yours. With a profile link, the kit also links to that profile so brands can check. Keep the numbers up to date; nothing refreshes them for you.
- **Your page numbers** (views, clicks and plays, click rate, most popular links, products, songs and videos, and devices) come from COVALink's own [Insights](#insights-and-qr-codes).
- **The editor** shows the kit beside the form as brands will see it. You can also add up to six **rates**, such as "Instagram post: $250". **Save** keeps your changes.
- **Sharing is off until you turn it on.** With **Share my media kit** on and saved, the kit is public at `/<handle>/media-kit` while your profile is published. It's hidden from search engines, but anyone with the link can see it, including your email and rates if you added them. To make a PDF, open it and print from your browser. While your page has a [lock or warning](#settings), the kit is behind it too.

## Audience

Each profile has an **Audience** page listing the people who signed up through its Subscribe block, its Subscribe button (turned on under [Header](#header)), its [business card](#business-card), a block locked by email or a pre-save's [Get Notified](#music-pre-save) (only those who chose to join). The list says which. Until someone signs up, a card in its place says whether visitors can sign up yet.

**Tools to grow your audience**, under the list, has a card for each tool that can bring people to your page or keep in touch with them: collecting subscribers, messages, the business card, locked links, the shop, your contact card, socials, video and music, short links and the media kit. **Set up** opens the place where you add the tool and changes nothing by itself; it becomes **Manage** once you've added it (for messages, turned them on). The business card, short links and media kit cards say **Open** instead, and the locked links card says **Open editor**. Hidden and archived blocks don't count. Swipe or scroll sideways to see them all, or use the arrows, which move one card at a time. Tools the administrator has turned off (Subscribe, messages or short links) aren't listed.

- **Double opt-in:** a visitor enters their address and gets an email with a confirmation link. The confirmation page shows what they're about to share (your page's address and, from a business card, their name, phone and note) before they confirm. They appear as a contact only after confirming. Unconfirmed sign-ups show as Pending with the email address partly hidden (`v•••@example.com`), stop working after 48 hours, and are then removed.
- **Limits:** to keep the form from being used to flood inboxes, each profile takes up to 60 sign-ups an hour, and all of one owner's profiles together up to 60 an hour and 200 a day. One email address gets at most three confirmation emails an hour and ten a day, however many pages it signs up on. Because these limits are shared, a flood of fake sign-ups can use them up for a while; your existing contacts are never affected.
- **Emails about new subscribers:** turn on **Email me about new subscribers** at the top of the Audience page to get an email when someone confirms. It's off until you do, and saves at once for this page only. You get at most one a day: the first person triggers it, and others who join in the next 24 hours don't. The email has the number of confirmed contacts, not who joined. Signing up yourself to try it uses that day's email. It goes to your account's address, which must be verified.
- **Consent:** the form shows a fixed line saying what the visitor shares with you and that they can remove it or leave at any time. That wording is saved with each contact.
- **Removal:** every email that confirms a new sign-up has a link that removes the address. You can also delete any contact from the Audience page.
- **Export:** **Export CSV** downloads your confirmed contacts (email, name, phone, note, where they signed up, confirmation time and the consent wording; sign-ups from the Subscribe block and button have only an email). COVALink doesn't send newsletters; use the file with your own email tool.
- **Email is required:** sign-ups are confirmed by email, so the Subscribe block and button aren't shown to visitors while the installation has no email configured, while the server can't tell visitors apart (the administrator hasn't set `TRUST_PROXY`, see [Deployment](DEPLOYMENT.md#trust_proxy)), or while the administrator has turned Subscribe off. The dashboard says so on the Audience page, in the block's editor and under **Header**. Existing contacts are kept either way.
- **Verify your email first:** a profile collects sign-ups only while its owner's email address is verified. If yours isn't, the Audience page, the block's editor and **Header** say so, and **Account → Send verification link** emails you a link.
- Deleting a profile deletes its contacts.

## Messages

Visitors can write to you from your page, and you answer from the dashboard. Each profile has its own inbox under **Messages**. The menu shows a dot when there's something new to read, and on a phone the paper plane at the top shows how many conversations.

**Turning it on:** messages are off until you turn them on under **Messages → Configure**, for each profile. There you also choose:

- whether your page has a **Message** button at its top right. You can add **Message** blocks as well, or instead;
- a **welcome message** of up to 150 characters;
- up to three **frequent questions** with answers, which visitors can open before they write.

These settings apply to your page as soon as you save them, without publishing.

**How a conversation goes:**

1. A visitor writes a message with their email address and, if they like, their name. The form says that you'll receive both.
2. They get an email with a link that shows the message once more. It reaches you only when they press **Send message** there. The link works for 48 hours, and a newer message replaces one that wasn't sent yet.
3. You get an email that says there's a new message, without its text, and answer in the inbox. Answering by replying to the email isn't possible.
4. The visitor gets an email with a link to the conversation. It opens directly in the browser where they opened the confirmation link, until 30 days after their last visit there, and **Message** on your page then offers **Continue your conversation**. In any other browser they enter a 6-digit code, which is emailed to them, so a forwarded link doesn't show anyone the messages, only which page they are with.

- **Save this chat to your device:** in the conversation, the visitor can save it to their phone or computer, with your page's name and profile picture as its icon (or a chat icon when the picture isn't uploaded to COVALink). Android and Chrome or Edge on a computer ask to install it; iPhone, iPad and Safari on a Mac show the steps. The saved chat opens straight into the conversation. On an iPhone or iPad it may ask once for an emailed code. It gets no notifications of its own; the emails still say when there's an answer.
- **One email at a time:** each side gets one email per conversation until they open it, however many messages follow.
- **Text only:** a message holds up to 2,000 characters, without attachments. Web addresses aren't links: copy one only if you trust the sender.
- **Star, Unread and Starred** help you find conversations again.
- **Block visitor** stops messages from that address to this profile, also from variations of it such as `name+other@example.com`. The visitor isn't told: their conversation shows as closed, and new messages don't arrive. Unblock them from the conversation or under **Configure**.
- **Delete conversation** deletes it for both sides, whoever does it, and can't be undone.
- **Closing:** a conversation closes 90 days after its last message. Nobody can write in it any more, and your page no longer offers **Continue your conversation**: the visitor starts a new one from your page. Both of you can still read it, the visitor from the emailed link, until it's deleted a year after its last message.
- **Limits:** each side can send 20 messages an hour and 100 a day in a conversation. New messages have the same hourly and daily limits as [sign-ups](#audience), counted separately, except that one email address gets at most three confirmation emails an hour and ten a day from both together.
- **What it needs:** the same as Subscribe: email set up on the server, a server that can tell visitors apart, and your own email address verified. The administrator can also turn messages off for everyone. While something is missing, visitors don't see the button or the blocks, and your inbox says why.
- Deleting a profile deletes its conversations and its list of blocked visitors.

## Shop

The shop is a page of products that link out to the stores that sell them. **Nothing is sold, paid for or stored inside COVALink:** a product is a picture, a title and a link to an outside store, such as an affiliate link or your own shop.

- **Adding products:** the **Content** section has two tabs, **Links** and **Shop**. On **Shop**, **+ Product** adds one that is only on the shop page; **Add** on the **Links** tab adds one that is on your page too. A product has a **Title**, a **Link**, one to eight **photos** each with a description for screen readers, and an optional **Price** and **Description**. Price is just text as you type it, such as "$25" or "from 20 EUR". Photos must be images you upload here, and the first is the cover. The link must be an `https` address. A product that is missing something is saved as **Incomplete** and doesn't publish until it is fixed. Products can be reordered, hidden and archived like other blocks. Each has two switches: **Show on my page** (also among your links, independent of the shop page) and **This link may earn me a commission** (a short note, "May earn commission", appears on its card, and a line next to **Visit store**; leave it off for links that earn you nothing). The **Shop** tab lists every product; the **Links** tab lists the ones shown on your page. Both lists use one order.
- **Publish your shop:** a switch at the top of the **Shop** tab. It's off until you turn it on, and the shop page needs at least one product that is shown and not archived. Products you show on your page work without the shop page. Like everything else, it goes live when you publish the profile.
- **Layout:** choose how products are shown: **List**, **Grid**, **Carousel** or **Showcase**. A product with several photos lets visitors page through them. Tapping a product opens a panel with its photos, price and description, and a **Visit store** button.
- **Show a Shop card on Home:** puts a card on your page that links to the shop, with a few of your photos and the number of products. It is separate from products you show on your page.
- **The public page:** at `https://<domain>/<handle>/shop`. It exists only while your profile is published, the shop switch is on and a product is on the shop; otherwise the address shows "not found". It follows the profile's search-engine setting under **Settings**. It works without JavaScript.
- **The Shop page in the dashboard,** after **Insights** in the menu (on a phone, under **More**):
  - **Shop views:** how often the shop page was opened in the period. A visitor counts once in 30 minutes.
  - **Product clicks:** clicks on your products, including **Visit store**.
  - **Click rate:** product clicks divided by shop views. It can pass 100%, because one visitor can click several products or come back.
  - **Products:** how many you have.
  - A table lists each product with its photo, store, price, status, clicks and the date it was added. Search by title or store, and filter by status: **Published** (on the page now), **Unpublished** (finished, but not on the page yet or hidden), **Incomplete** (needs attention) and **Archived**. Archived products are hidden until you ask for them. **Add product** and each row open the **Shop** tab in the editor, which is the only place products change.
- Product clicks also count in your [Insights](#insights-and-qr-codes) totals and under **Most clicked**; shop views appear only on the Shop page.

## Footer links

Every public page ends with a small row of links: **Cookies**, **Report**, **Privacy** and **About this account**.

- **Cookies** opens **Your privacy choices**, where a visitor decides about two things. It links to the site's Cookies page while the administrator has published one.
  - **Videos and music** come from other sites. A player loads only when it's pressed. For a visitor who turned this off, a press asks first: **Play once**, **Always allow**, or open it on the provider's site.
  - **Visit statistics** are your view and click counts. A visitor who turns them off is no longer counted; links, forms and messages work the same.
  - A choice covers every page on the site, in that browser, for 6 months. Until a visitor chooses, visits are counted and players work when pressed. For a browser that sends Global Privacy Control, both are off until the visitor allows them.
  - On a first visit, a banner asks the same on the page or the shop, unless the administrator has switched it off. It never blocks the page.
- **Privacy** opens the site's own page. The link appears only while the administrator has published it (see **Site pages** under [Administration](#administration)).
- **Report** opens a form where a visitor picks a category, describes what they saw and, if they want, leaves an email address for a reply. Copyright and trademark reports also ask for the rights holder and the work. The page's owner can't hide Report and doesn't see the reports. The administrator does.
- **About this account** opens a pop-up built from what is already stored: the page's picture and handle, the month and year it was created, the social platforms it links to, and whether it has a Shop. You can add a text of your own under [**Settings**](#settings). Turn the pop-up off there, or under **Design > Footer > Show About this account**.
- The editor's preview shows the row too. Its pop-ups open, but a report can't be sent and a choice can't be saved from there, and the Privacy link opens in a new tab. The banner isn't shown.

## Administration

Administrators see **Admin** in the dashboard (`/admin`).

- **Overview:** the installation's status: the version, whether the database and image storage are working, the number of applied migrations, whether email is configured, and the analytics retention.
- **Users:** search and filter accounts and open an account to see its profiles. Administrators can disable or re-enable ordinary users; disabling signs the user out everywhere and takes their profiles offline. Only the super administrator can make a user an administrator or remove administrator rights. Nobody can change their own account here.
  - **Can't sign in?** For someone who is locked out, the super administrator can turn off their two-step sign-in, or make a password reset link that works once within an hour. Both ask for the super administrator's own password and are recorded in the audit log, and the person gets an email if the installation can send it. Make sure it's really them who is asking, and send the link only to them: whoever has it can use it.
  - Nobody can do this for the super administrator. [A command on the server](DEPLOYMENT.md#a-lost-second-step) can.
- **Settings:** the site name, a feedback address, whether search engines get a [sitemap](CONFIGURATION.md#search-engines) (off until it's turned on), whether first-time visitors see the [privacy banner](#footer-links) (on until it's turned off), profiles per account, image storage and upload limits, analytics retention, whether Subscribe blocks are allowed, whether pre-saves can offer [release emails](EMAIL_DELIVERY.md#release-emails) (off until it's turned on) and how many go out a day, whether visitors can send messages (turning them off keeps every conversation), whether short links are allowed (turning them off stops every short link from redirecting; links and counts are kept), and whether media kits may read public social profiles ([what that sends](DEPLOYMENT.md#15-requests-to-social-platforms)). Whether people may connect their own AI apps ([what that allows](../SECURITY.md#connected-apps)) is off until it's turned on; turning it off stops every connected app at once and keeps the connections for later. That setting and the registration settings (public sign-up and invite-only mode) can be changed only by the super administrator. Invite-only mode closes registration completely, because invitations aren't implemented.
  - **Privacy choices banner:** turned off, visitors can still choose under **Cookies** in the footer, and their choices still count. If you published a Cookies or Privacy page before this was added, its text may say there is nothing to accept or decline: edit it to mention the choices. The current templates have the wording, but **Reset to template** replaces your own text and unpublishes the page. The same goes for the cookie that [pages with a lock or warning](#settings) set, and for the [UTM parameters](#settings) owners can turn on.
  - **Feedback address:** adds "Got ideas? Share feedback" to the foot of dashboard pages, but not to the profile editor or the admin pages. It leads to an `https://` address, or to an email address written as `mailto:feedback@example.com`, without a subject or other additions. Everyone with an account can see it. Leave it empty to hide the line.
- **Site pages:** the pages behind the footer links: Privacy, Cookies, Terms, Community rules and Contact, served at `/legal/<page>`. Each starts from a template filled from the site settings. You edit plain text with `# Heading`, `## Subheading`, `- List item` and `[text](https://…)` links (no HTML or scripts), then **Publish**. **Save**, **Publish**, **Unpublish** and **Reset to template** are recorded in the audit log, and a published page shows its last updated date. Resetting replaces your text and unpublishes the page. The templates describe how the software works. They aren't legal advice, so review them before publishing. Needs the permission to manage settings.
- **Reports:** reports from visitors, newest first, filtered by **Open**, **Dismissed** and **Acted on**, 50 at a time (**Show older** for more). Each shows the category, the page, the details and any email address. Mark a report **Dismissed** or **Acted on**, or reopen it; each change is recorded in the audit log and removes the reporter's email address. Email addresses are also removed 90 days after a report was sent. Reports are limited per visitor, and need `TRUST_PROXY` for that ([DEPLOYMENT.md](DEPLOYMENT.md)); until it is set, all visitors share one limit. Needs the permission to moderate profiles.
- **Audit log:** every administrative and sensitive account change, newest first, with who made it and when.

Email delivery is configured by the installation's operator through environment variables, not in the admin pages ([EMAIL_DELIVERY.md](EMAIL_DELIVERY.md)).
