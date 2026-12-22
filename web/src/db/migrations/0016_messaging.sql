CREATE TABLE "blocked_visitors" (
	"profile_id" uuid NOT NULL,
	"email_key" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocked_visitors_profile_id_email_key_pk" PRIMARY KEY("profile_id","email_key")
);
--> statement-breakpoint
CREATE TABLE "conversation_access" (
	"conversation_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"code_hash" text,
	"tries" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "conversation_access_conversation_id_token_hash_pk" PRIMARY KEY("conversation_id","token_hash"),
	CONSTRAINT "conversation_access_hash_format" CHECK ("conversation_access"."token_hash" ~ '^[0-9a-f]{64}$' and ("conversation_access"."code_hash" is null or "conversation_access"."code_hash" ~ '^[0-9a-f]{64}$'))
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"email" text NOT NULL,
	"email_key" text NOT NULL,
	"name" text,
	"status" text NOT NULL,
	"confirm_token_hash" text,
	"starred" boolean DEFAULT false NOT NULL,
	"owner_unread" boolean DEFAULT false NOT NULL,
	"owner_notified" boolean DEFAULT false NOT NULL,
	"visitor_notified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_confirm_token_hash_unique" UNIQUE("confirm_token_hash"),
	CONSTRAINT "conversations_status_valid" CHECK (("conversations"."status" = 'pending' and "conversations"."confirm_token_hash" is not null) or ("conversations"."status" = 'open' and "conversations"."confirm_token_hash" is null)),
	CONSTRAINT "conversations_token_format" CHECK ("conversations"."confirm_token_hash" is null or "conversations"."confirm_token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "conversations_email_format" CHECK (char_length("conversations"."email") <= 254 and "conversations"."email" = lower("conversations"."email")),
	CONSTRAINT "conversations_name_length" CHECK ("conversations"."name" is null or char_length("conversations"."name") between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"sender" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_sender_valid" CHECK ("messages"."sender" in ('visitor', 'owner')),
	CONSTRAINT "messages_body_length" CHECK (char_length("messages"."body") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "messaging" jsonb;--> statement-breakpoint
ALTER TABLE "blocked_visitors" ADD CONSTRAINT "blocked_visitors_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_access" ADD CONSTRAINT "conversation_access_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_access_expires_idx" ON "conversation_access" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "conversations_profile_last_idx" ON "conversations" USING btree ("profile_id","last_message_at");--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_pending_idx" ON "conversations" USING btree ("profile_id","email") WHERE "conversations"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "conversations_unread_idx" ON "conversations" USING btree ("profile_id") WHERE "conversations"."owner_unread";--> statement-breakpoint
CREATE INDEX "conversations_last_message_idx" ON "conversations" USING btree ("last_message_at");--> statement-breakpoint
CREATE INDEX "messages_conversation_idx" ON "messages" USING btree ("conversation_id","created_at");