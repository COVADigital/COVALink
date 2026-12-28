CREATE TABLE "presave_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"block_id" uuid NOT NULL,
	"email" text,
	"contact_id" uuid,
	"state" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "presave_notices_profile_block_email_key" UNIQUE("profile_id","block_id","email"),
	CONSTRAINT "presave_notices_state_valid" CHECK ("presave_notices"."state" in ('pending', 'waiting', 'sending', 'sent', 'failed', 'uncertain', 'expired')),
	CONSTRAINT "presave_notices_email_cleared" CHECK (("presave_notices"."email" is null) = ("presave_notices"."state" in ('sent', 'failed', 'uncertain', 'expired'))),
	CONSTRAINT "presave_notices_email_format" CHECK ("presave_notices"."email" is null or (char_length("presave_notices"."email") <= 254 and "presave_notices"."email" = lower("presave_notices"."email"))),
	CONSTRAINT "presave_notices_attempts_range" CHECK ("presave_notices"."attempts" between 0 and 5),
	CONSTRAINT "presave_notices_lease_consistency" CHECK (("presave_notices"."lease_until" is not null) = ("presave_notices"."state" = 'sending')),
	CONSTRAINT "presave_notices_finished_consistency" CHECK (("presave_notices"."finished_at" is not null) = ("presave_notices"."state" in ('sent', 'failed', 'uncertain', 'expired'))),
	CONSTRAINT "presave_notices_confirmed_consistency" CHECK (("presave_notices"."state" <> 'pending' or "presave_notices"."confirmed_at" is null) and ("presave_notices"."state" not in ('waiting', 'sending') or "presave_notices"."confirmed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "audience_contacts" DROP CONSTRAINT "audience_contacts_last_source_valid";--> statement-breakpoint
ALTER TABLE "audience_contacts" DROP CONSTRAINT "audience_contacts_source_valid";--> statement-breakpoint
ALTER TABLE "presave_notices" ADD CONSTRAINT "presave_notices_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presave_notices" ADD CONSTRAINT "presave_notices_contact_id_audience_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."audience_contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "presave_notices_waiting_idx" ON "presave_notices" USING btree ("next_attempt_at","id") WHERE "presave_notices"."state" = 'waiting';--> statement-breakpoint
CREATE INDEX "presave_notices_lease_idx" ON "presave_notices" USING btree ("lease_until") WHERE "presave_notices"."state" = 'sending';--> statement-breakpoint
CREATE INDEX "presave_notices_pending_idx" ON "presave_notices" USING btree ("created_at") WHERE "presave_notices"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "presave_notices_finished_idx" ON "presave_notices" USING btree ("finished_at") WHERE "presave_notices"."finished_at" is not null;--> statement-breakpoint
CREATE INDEX "presave_notices_contact_idx" ON "presave_notices" USING btree ("contact_id") WHERE "presave_notices"."contact_id" is not null;--> statement-breakpoint
ALTER TABLE "audience_contacts" ADD CONSTRAINT "audience_contacts_last_source_valid" CHECK ("audience_contacts"."last_source" in ('block', 'card', 'button', 'unlock', 'presave'));--> statement-breakpoint
ALTER TABLE "audience_contacts" ADD CONSTRAINT "audience_contacts_source_valid" CHECK (("audience_contacts"."source" in ('block', 'unlock', 'presave') and "audience_contacts"."block_id" is not null) or ("audience_contacts"."source" in ('card', 'button') and "audience_contacts"."block_id" is null));