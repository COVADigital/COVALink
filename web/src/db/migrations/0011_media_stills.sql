-- An animation's still first frame is a second media_assets row that points at the animation.
-- Only adds: existing rows keep an empty still_of, and no row is rewritten.
-- Drizzle generated the unique constraint after the foreign key; it has to exist first, because
-- PostgreSQL needs it on exactly the referenced columns. id is already unique, so it can't fail.
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_id_owner_unique" UNIQUE("id","owner_id");--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "still_of" uuid;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_still_of_fk" FOREIGN KEY ("still_of","owner_id") REFERENCES "public"."media_assets"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "media_assets_still_of_idx" ON "media_assets" USING btree ("still_of");--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_still_not_self" CHECK ("media_assets"."still_of" <> "media_assets"."id");