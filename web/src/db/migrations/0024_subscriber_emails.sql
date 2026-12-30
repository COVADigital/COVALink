ALTER TABLE "profiles" ADD COLUMN "notify_new_subscriber" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "subscriber_emailed_at" timestamp with time zone;