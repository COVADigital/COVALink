CREATE TABLE "retired_short_link_slugs" (
	"slug" text PRIMARY KEY NOT NULL,
	"retired_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Written by hand (Drizzle doesn't model triggers): every removed short link retires its ending, whatever removed it.
CREATE FUNCTION "retire_short_link_slug"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "retired_short_link_slugs" ("slug") VALUES (OLD."slug") ON CONFLICT ("slug") DO NOTHING;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "short_links_retire_slug" AFTER DELETE ON "short_links" FOR EACH ROW EXECUTE FUNCTION "retire_short_link_slug"();
