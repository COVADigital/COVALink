import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { ProfileDocument } from "@/features/profiles/document";
import { users } from "./auth";

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow()
  .$onUpdate(() => new Date());

/**
 * A public page. One user may own several. Visual content lives in two JSONB
 * snapshots validated by `profileDocumentSchema`: `draft` (what the editor
 * changes) and `published` (what visitors see). `draft` may also hold an
 * unfinished draft under `incomplete` (`incompleteDraftSchema`), which is
 * never published.
 */
export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    handle: text("handle").notNull().unique(),
    label: text("label").notNull(),
    isPublished: boolean("is_published").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    verified: boolean("verified").notNull().default(false),
    draft: jsonb("draft").$type<ProfileDocument>().notNull(),
    published: jsonb("published").$type<ProfileDocument>(),
    // Optimistic concurrency: every draft write increments draftRevision and
    // must name the revision it was based on. publishedRevision records which
    // draft revision the published snapshot came from.
    draftRevision: integer("draft_revision").notNull().default(0),
    publishedRevision: integer("published_revision"),
    draftUpdatedAt: timestamp("draft_updated_at", { withTimezone: true }).notNull().defaultNow(),
    // Business card settings (`cardSchema` in features/cards/card.ts); null until first saved. Not part of the page.
    card: jsonb("card"),
    // Media kit settings (`mediaKitSchema` in features/media-kit/kit.ts); null until first saved. Not part of the page.
    mediaKit: jsonb("media_kit"),
    // Messaging settings (`messagingSchema` in features/messaging/settings.ts); null until first saved. Not part of the page.
    messaging: jsonb("messaging"),
    // What the owner says the page is for (features/profiles/page-types.ts); null until answered. Not part of the page.
    pageType: text("page_type"),
    pageGoal: text("page_goal"),
    // Whether the owner gets an email about new subscribers, and when the last one was claimed (features/audience/service.ts). Not part of the page.
    notifyNewSubscriber: boolean("notify_new_subscriber").notNull().default(false),
    subscriberEmailedAt: timestamp("subscriber_emailed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("profiles_owner_id_idx").on(t.ownerId),
    check(
      "profiles_page_type_valid",
      sql`${t.pageType} in ('musician', 'artist', 'creator', 'podcaster', 'author', 'beauty', 'restaurant', 'fitness', 'services', 'realestate', 'nonprofit', 'portfolio', 'shop', 'other')`,
    ),
    check("profiles_page_goal_valid", sql`${t.pageGoal} in ('bookings', 'sell', 'list', 'heard', 'hired', 'support', 'share')`),
    check("profiles_handle_format", sql`${t.handle} ~ '^[a-z0-9][a-z0-9_-]{1,29}$'`),
    check(
      "profiles_published_consistency",
      sql`(${t.publishedRevision} is null and ${t.published} is null and ${t.isPublished} = false) or (${t.publishedRevision} is not null and ${t.published} is not null and ${t.publishedRevision} <= ${t.draftRevision})`,
    ),
  ],
);

/** Reserved for per-profile custom domains (not used by the MVP). */
export const profileDomains = pgTable("profile_domains", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  hostname: text("hostname").notNull().unique(),
  verificationToken: text("verification_token").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt,
});

/**
 * Uploaded images. Every row is a re-encoded WebP stored
 * at the server-generated `storage_key`; the file is served only while the
 * row exists. Dimensions are the stored output's, within the kind's box. An
 * animation has a second row, its still first frame, removed with it.
 */
export const mediaAssets = pgTable(
  "media_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["avatar", "background"] }).notNull(),
    storageKey: text("storage_key").notNull().unique(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    originalName: text("original_name"),
    /** Set only on the still first frame of an animation: the animation's row. Such rows are hidden from the library. */
    stillOf: uuid("still_of"),
    createdAt,
  },
  (t) => [
    // The key the still reference points at; with the owner in it, a still can only belong to its animation's owner.
    unique("media_assets_id_owner_unique").on(t.id, t.ownerId),
    foreignKey({ name: "media_assets_still_of_fk", columns: [t.stillOf, t.ownerId], foreignColumns: [t.id, t.ownerId] }).onDelete("cascade"),
    check("media_assets_still_not_self", sql`${t.stillOf} <> ${t.id}`),
    // One still per animation; also serves the still lookup and the cascade.
    uniqueIndex("media_assets_still_of_idx").on(t.stillOf),
    index("media_assets_owner_kind_created_idx").on(t.ownerId, t.kind, t.createdAt),
    check("media_assets_kind_valid", sql`${t.kind} in ('avatar', 'background')`),
    check("media_assets_mime_webp", sql`${t.mimeType} = 'image/webp'`),
    check("media_assets_size_range", sql`${t.sizeBytes} between 1 and 16777216`),
    check(
      "media_assets_dimensions",
      sql`${t.width} >= 1 and ${t.height} >= 1 and ((${t.kind} = 'avatar' and ${t.width} <= 512 and ${t.height} <= 512) or (${t.kind} = 'background' and ${t.width} <= 2048 and ${t.height} <= 2048))`,
    ),
    check(
      "media_assets_storage_key_format",
      sql`${t.storageKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.webp$'`,
    ),
    check("media_assets_original_name_length", sql`${t.originalName} is null or char_length(${t.originalName}) between 1 and 100`),
  ],
);

/**
 * Durable per-user upload-attempt counter: one row per user per fixed
 * hourly window, incremented before an upload body is read. Independent of
 * `media_assets`, so deleting uploads never frees attempts.
 */
export const mediaUploadAttempts = pgTable(
  "media_upload_attempts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.windowStart] }),
    check("media_upload_attempts_positive", sql`${t.attempts} >= 1`),
  ],
);

/**
 * Accepted profile views and link clicks. No IP address,
 * user agent or full referrer URL is ever stored. `visitor_hash` is a
 * pseudonymous daily identifier, present only when a trusted client address
 * was available (TRUST_PROXY=true behind a verified proxy).
 */
export const analyticsEvents = pgTable(
  "analytics_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    type: text("type", { enum: ["view", "click", "shop_view"] }).notNull(),
    // Not a foreign key: blocks live inside the profile document.
    blockId: uuid("block_id"),
    // Which part of a block was pressed (a social icon's position, `share`) or which top-bar button (`share`, `message`, `subscribe`, no block).
    target: text("target"),
    visitorHash: text("visitor_hash"),
    referrerHost: text("referrer_host"),
    device: text("device", { enum: ["mobile", "tablet", "desktop", "unknown"] }).notNull(),
    source: text("source"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("analytics_events_profile_time_idx").on(t.profileId, t.occurredAt),
    index("analytics_events_profile_type_time_idx").on(t.profileId, t.type, t.occurredAt),
    index("analytics_events_time_idx").on(t.occurredAt),
    // Repeat-view suppression and the per-visitor ingestion limit.
    index("analytics_events_visitor_idx")
      .on(t.profileId, t.type, t.visitorHash, t.occurredAt)
      .where(sql`${t.visitorHash} is not null`),
    check("analytics_events_type_valid", sql`${t.type} in ('view', 'click', 'shop_view')`),
    check("analytics_events_device_valid", sql`${t.device} in ('mobile', 'tablet', 'desktop', 'unknown')`),
    check(
      "analytics_events_block_by_type",
      sql`(${t.type} in ('view', 'shop_view') and ${t.blockId} is null and ${t.target} is null) or (${t.type} = 'click' and (${t.blockId} is not null or (${t.target} is not null and ${t.target} in ('share', 'message', 'subscribe'))))`,
    ),
    check("analytics_events_target_format", sql`${t.target} is null or ${t.target} ~ '^[a-z0-9_-]{1,32}$'`),
    check("analytics_events_visitor_hash_format", sql`${t.visitorHash} is null or ${t.visitorHash} ~ '^[0-9a-f]{64}$'`),
    check("analytics_events_source_format", sql`${t.source} is null or ${t.source} ~ '^[a-z0-9_-]{1,32}$'`),
    check(
      "analytics_events_referrer_host_format",
      sql`${t.referrerHost} is null or (char_length(${t.referrerHost}) <= 253 and ${t.referrerHost} ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$')`,
    ),
  ],
);

/**
 * Short links: an owner's own short address (`/s/{slug}`, or `{SHORT_LINK_DOMAIN}/{slug}`) that redirects to a
 * web address. Slugs are unique across the installation and never reused. An archived or deleted link no longer
 * redirects; deleting the profile deletes its links.
 */
export const shortLinks = pgTable(
  "short_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    url: text("url").notNull(),
    label: text("label").notNull().default(""),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    // Deleted: hidden, its address and label cleared, but the row stays so its slug is never reused (a printed QR
    // code can't start leading to someone else's page) and it still counts toward the creation limits.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("short_links_profile_idx").on(t.profileId, t.createdAt),
    check("short_links_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'`),
    check(
      "short_links_url_length",
      sql`(${t.deletedAt} is null and char_length(${t.url}) between 1 and 2048) or (${t.deletedAt} is not null and ${t.url} = '')`,
    ),
    check("short_links_label_length", sql`char_length(${t.label}) <= 60`),
  ],
);

/**
 * Endings that can never be used again: a trigger on `short_links` adds one whenever a row is removed, including by
 * the cascade when a profile or an account is deleted (a deleted link otherwise stays in `short_links` itself). Only
 * the ending is kept, never the address, the label or who had it.
 */
export const retiredShortLinkSlugs = pgTable("retired_short_link_slugs", {
  slug: text("slug").primaryKey(),
  retiredAt: timestamp("retired_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Clicks per short link and UTC day: a count only, with nothing about the visitor. */
export const shortLinkClicks = pgTable(
  "short_link_clicks",
  {
    shortLinkId: uuid("short_link_id")
      .notNull()
      .references(() => shortLinks.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    clicks: integer("clicks").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.shortLinkId, t.day] }), check("short_link_clicks_positive", sql`${t.clicks} >= 0`)],
);

/**
 * Random per-UTC-day salts for visitor hashing: 32 random
 * bytes, base64url. `npm run analytics:purge` deletes every salt older than
 * yesterday, after which that day's hashes can't be recomputed.
 */
export const analyticsSalts = pgTable(
  "analytics_salts",
  {
    day: date("day").primaryKey(),
    salt: text("salt").notNull(),
  },
  (t) => [check("analytics_salts_salt_format", sql`${t.salt} ~ '^[A-Za-z0-9_-]{43}$'`)],
);

export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  role: text("role", { enum: ["admin", "user"] }).notNull().default("user"),
  invitedBy: text("invited_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt,
});

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt,
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt,
  },
  (t) => [index("audit_logs_created_at_idx").on(t.createdAt), index("audit_logs_actor_idx").on(t.actorId)],
);

/**
 * Visitors who signed up through a profile's Subscribe block or its business card. A row starts
 * `pending` and becomes `confirmed` through the emailed link (double opt-in);
 * the link works for 48 hours from `created_at`, and pending rows whose latest
 * sign-up (`last_signup_at`) is older than that are deleted on the next sign-up
 * to any profile. Only SHA-256 hashes of the confirm and remove tokens are stored.
 * `consent_text` keeps the wording the visitor agreed to.
 */
export const audienceContacts = pgTable(
  "audience_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    status: text("status", { enum: ["pending", "confirmed"] }).notNull(),
    consentText: text("consent_text").notNull(),
    // Where they signed up: a Subscribe block, the page's Subscribe button, the business card's share-back form (features/cards), a block locked by email, or a pre-save's Get Notified form (features/presave-notify).
    source: text("source", { enum: ["block", "card", "button", "unlock", "presave"] }).notNull().default("block"),
    // Not a foreign key: blocks live inside the profile document. Set only for `block`, `unlock` and `presave` sign-ups.
    blockId: uuid("block_id"),
    // What a card sign-up shared besides the email (an email lock: only a name); Subscribe blocks ask only for the email.
    name: text("name"),
    // Canonical (`canonicalPhone`): an optional leading + and 4–15 digits. Not verified, unlike the email.
    phone: text("phone"),
    note: text("note"),
    confirmTokenHash: text("confirm_token_hash").unique(),
    removeTokenHash: text("remove_token_hash").notNull().unique(),
    // When the emailed link was issued; with source, block_id, the details and consent_text it belongs to that link.
    createdAt,
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    // The latest sign-up for this address, which the owner's list shows for a pending row. Kept apart from the link's
    // own fields so a repeat that sends no email (recipient over quota) looks the same to the owner without changing them.
    lastSignupAt: timestamp("last_signup_at", { withTimezone: true }).notNull().defaultNow(),
    lastSource: text("last_source", { enum: ["block", "card", "button", "unlock", "presave"] }).notNull().default("block"),
  },
  (t) => [
    unique("audience_contacts_profile_email_key").on(t.profileId, t.email),
    index("audience_contacts_profile_status_idx").on(t.profileId, t.status, t.createdAt),
    // For the sweep of expired pending sign-ups across all profiles.
    index("audience_contacts_pending_last_signup_idx").on(t.lastSignupAt).where(sql`${t.status} = 'pending'`),
    check("audience_contacts_status_valid", sql`${t.status} in ('pending', 'confirmed')`),
    check("audience_contacts_last_source_valid", sql`${t.lastSource} in ('block', 'card', 'button', 'unlock', 'presave')`),
    check(
      "audience_contacts_source_valid",
      sql`(${t.source} in ('block', 'unlock', 'presave') and ${t.blockId} is not null) or (${t.source} in ('card', 'button') and ${t.blockId} is null)`,
    ),
    check("audience_contacts_name_length", sql`${t.name} is null or char_length(${t.name}) between 1 and 100`),
    check("audience_contacts_phone_format", sql`${t.phone} is null or ${t.phone} ~ '^[+]?[0-9]{4,15}$'`),
    check("audience_contacts_note_length", sql`${t.note} is null or char_length(${t.note}) between 1 and 500`),
    check("audience_contacts_email_format", sql`char_length(${t.email}) <= 254 and ${t.email} = lower(${t.email})`),
    check(
      "audience_contacts_status_consistency",
      sql`(${t.status} = 'pending' and ${t.confirmTokenHash} is not null and ${t.confirmedAt} is null) or (${t.status} = 'confirmed' and ${t.confirmTokenHash} is null and ${t.confirmedAt} is not null)`,
    ),
    check("audience_contacts_token_format", sql`${t.removeTokenHash} ~ '^[0-9a-f]{64}$' and (${t.confirmTokenHash} is null or ${t.confirmTokenHash} ~ '^[0-9a-f]{64}$')`),
  ],
);

/**
 * One visitor waiting for one pre-save's release email (features/presave-notify): `pending` until they confirm through
 * the emailed link, then `waiting`, `sending` while one server holds it, and at last a finished state. The address is
 * cleared in the same statement that finishes a row. The release date isn't copied here: the sender reads it from the
 * published page.
 */
export const presaveNotices = pgTable(
  "presave_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    // Not a foreign key: blocks live inside the profile document.
    blockId: uuid("block_id").notNull(),
    // Stored lowercase. Null once the row is finished.
    email: text("email"),
    // Set only when this sign-up put the address on the audience list, so leaving takes it off again.
    contactId: uuid("contact_id").references(() => audienceContacts.id, { onDelete: "set null" }),
    state: text("state", { enum: ["pending", "waiting", "sending", "sent", "failed", "uncertain", "expired"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    // The latest sign-up while pending; the 48 hours run from it.
    createdAt,
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    // Nulls are distinct, so finished rows never stand in the way of a new sign-up. Also serves the counts by block.
    unique("presave_notices_profile_block_email_key").on(t.profileId, t.blockId, t.email),
    index("presave_notices_waiting_idx").on(t.nextAttemptAt, t.id).where(sql`${t.state} = 'waiting'`),
    index("presave_notices_lease_idx").on(t.leaseUntil).where(sql`${t.state} = 'sending'`),
    index("presave_notices_pending_idx").on(t.createdAt).where(sql`${t.state} = 'pending'`),
    index("presave_notices_finished_idx").on(t.finishedAt).where(sql`${t.finishedAt} is not null`),
    index("presave_notices_contact_idx").on(t.contactId).where(sql`${t.contactId} is not null`),
    check("presave_notices_state_valid", sql`${t.state} in ('pending', 'waiting', 'sending', 'sent', 'failed', 'uncertain', 'expired')`),
    check("presave_notices_email_cleared", sql`(${t.email} is null) = (${t.state} in ('sent', 'failed', 'uncertain', 'expired'))`),
    check("presave_notices_email_format", sql`${t.email} is null or (char_length(${t.email}) <= 254 and ${t.email} = lower(${t.email}))`),
    check("presave_notices_attempts_range", sql`${t.attempts} between 0 and 5`),
    check("presave_notices_lease_consistency", sql`(${t.leaseUntil} is not null) = (${t.state} = 'sending')`),
    check("presave_notices_finished_consistency", sql`(${t.finishedAt} is not null) = (${t.state} in ('sent', 'failed', 'uncertain', 'expired'))`),
    check(
      "presave_notices_confirmed_consistency",
      sql`(${t.state} <> 'pending' or ${t.confirmedAt} is null) and (${t.state} not in ('waiting', 'sending') or ${t.confirmedAt} is not null)`,
    ),
  ],
);

/**
 * A visitor's conversation with a profile's owner. It starts `pending`, holding one message, until the visitor
 * confirms it through the emailed link (48 hours from `created_at`); the owner sees only `open` ones. Closed to both
 * sides 90 days after `last_message_at` and deleted 12 months after it (features/messaging/service.ts).
 */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    // The address without its aliases (`recipientKey`), which blocking matches.
    emailKey: text("email_key").notNull(),
    name: text("name"),
    status: text("status", { enum: ["pending", "open"] }).notNull(),
    confirmTokenHash: text("confirm_token_hash").unique(),
    starred: boolean("starred").notNull().default(false),
    ownerUnread: boolean("owner_unread").notNull().default(false),
    // An email about new messages went out and that side hasn't opened the conversation since.
    ownerNotified: boolean("owner_notified").notNull().default(false),
    visitorNotified: boolean("visitor_notified").notNull().default(false),
    createdAt,
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conversations_profile_last_idx").on(t.profileId, t.lastMessageAt),
    // One unconfirmed message per address and page.
    uniqueIndex("conversations_pending_idx").on(t.profileId, t.email).where(sql`${t.status} = 'pending'`),
    // The unread count shown on every dashboard page.
    index("conversations_unread_idx").on(t.profileId).where(sql`${t.ownerUnread}`),
    // For the sweep of expired conversations across all profiles.
    index("conversations_last_message_idx").on(t.lastMessageAt),
    check("conversations_status_valid", sql`(${t.status} = 'pending' and ${t.confirmTokenHash} is not null) or (${t.status} = 'open' and ${t.confirmTokenHash} is null)`),
    check("conversations_token_format", sql`${t.confirmTokenHash} is null or ${t.confirmTokenHash} ~ '^[0-9a-f]{64}$'`),
    check("conversations_email_format", sql`char_length(${t.email}) <= 254 and ${t.email} = lower(${t.email})`),
    check("conversations_name_length", sql`${t.name} is null or char_length(${t.name}) between 1 and 100`),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    sender: text("sender", { enum: ["visitor", "owner"] }).notNull(),
    // Plain text, never rendered as anything else.
    body: text("body").notNull(),
    createdAt,
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    check("messages_sender_valid", sql`${t.sender} in ('visitor', 'owner')`),
    check("messages_body_length", sql`char_length(${t.body}) between 1 and 2000`),
  ],
);

/**
 * Browsers a visitor opened a conversation in. With `code_hash` set the browser is still waiting for the emailed code
 * and has no access. Only hashes of the browser's cookie and of the code are stored.
 */
export const conversationAccess = pgTable(
  "conversation_access",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    codeHash: text("code_hash"),
    tries: integer("tries").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.tokenHash] }),
    index("conversation_access_expires_idx").on(t.expiresAt),
    check("conversation_access_hash_format", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$' and (${t.codeHash} is null or ${t.codeHash} ~ '^[0-9a-f]{64}$')`),
  ],
);

/** Visitors a profile's owner blocked from messaging that profile. */
export const blockedVisitors = pgTable(
  "blocked_visitors",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    emailKey: text("email_key").notNull(),
    // As the visitor typed it, for the owner's list.
    email: text("email").notNull(),
    createdAt,
  },
  (t) => [primaryKey({ columns: [t.profileId, t.emailKey] })],
);

/**
 * A visitor's report about a public page. `handle` is a copy, so the report still names the page after it is
 * deleted or renamed. `reporter_email` is cleared when the report is closed and after 90 days.
 */
export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id").references(() => profiles.id, { onDelete: "set null" }),
    handle: text("handle").notNull(),
    category: text("category").notNull(),
    details: text("details").notNull(),
    reporterEmail: text("reporter_email"),
    rightsHolder: text("rights_holder"),
    work: text("work"),
    status: text("status").notNull().default("open"),
    handledBy: text("handled_by").references(() => users.id, { onDelete: "set null" }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    index("reports_status_created_at_idx").on(t.status, t.createdAt),
    check(
      "reports_category_valid",
      sql`${t.category} in ('scam', 'bullying', 'restricted', 'adult', 'false_info', 'self_harm', 'hate', 'intimate_image', 'copyright', 'other')`,
    ),
    check("reports_status_valid", sql`${t.status} in ('open', 'dismissed', 'actioned')`),
  ],
);
