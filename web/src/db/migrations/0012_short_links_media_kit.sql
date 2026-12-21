CREATE TABLE "short_link_clicks" (
	"short_link_id" uuid NOT NULL,
	"day" date NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "short_link_clicks_short_link_id_day_pk" PRIMARY KEY("short_link_id","day"),
	CONSTRAINT "short_link_clicks_positive" CHECK ("short_link_clicks"."clicks" >= 0)
);
--> statement-breakpoint
CREATE TABLE "short_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"url" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "short_links_slug_unique" UNIQUE("slug"),
	CONSTRAINT "short_links_slug_format" CHECK ("short_links"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
	CONSTRAINT "short_links_url_length" CHECK (char_length("short_links"."url") between 1 and 2048),
	CONSTRAINT "short_links_label_length" CHECK (char_length("short_links"."label") <= 60)
);
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "media_kit" jsonb;--> statement-breakpoint
ALTER TABLE "short_link_clicks" ADD CONSTRAINT "short_link_clicks_short_link_id_short_links_id_fk" FOREIGN KEY ("short_link_id") REFERENCES "public"."short_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_links" ADD CONSTRAINT "short_links_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "short_links_profile_idx" ON "short_links" USING btree ("profile_id","created_at");