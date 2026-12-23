CREATE TABLE "coin_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"amount" integer NOT NULL,
	"balance" integer NOT NULL,
	"reason" text NOT NULL,
	"item" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_rewards" (
	"code" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"game_id" text NOT NULL,
	"coins" integer NOT NULL,
	"aura" integer NOT NULL,
	"xp" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_wallet" (
	"user_id" text PRIMARY KEY NOT NULL,
	"coins" integer DEFAULT 0 NOT NULL,
	"aura" integer DEFAULT 0 NOT NULL,
	"best_aura" integer DEFAULT 0 NOT NULL,
	"day" text DEFAULT '' NOT NULL,
	"day_coins" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_coins" CHECK ("user_wallet"."coins" >= 0),
	CONSTRAINT "wallet_aura" CHECK ("user_wallet"."aura" >= 0)
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "loadout" SET DEFAULT '{"outfit":"outfitBase","melee":"fists","heal":"heal_basic","boost":"boost_basic","aura":"aura_spark","player_icon":"","crosshair":{"type":"crosshair_default","color":16777215,"size":"1.00","stroke":"0.00"},"emotes":["emote_happyface","emote_thumbsup","emote_surviv","emote_sadface","",""]}'::json;--> statement-breakpoint
ALTER TABLE "coin_ledger" ADD CONSTRAINT "coin_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "match_rewards" ADD CONSTRAINT "match_rewards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "user_wallet" ADD CONSTRAINT "user_wallet_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "idx_coin_ledger_user" ON "coin_ledger" USING btree ("user_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_match_rewards_user_game" ON "match_rewards" USING btree ("user_id","game_id");--> statement-breakpoint
CREATE INDEX "idx_match_rewards_created" ON "match_rewards" USING btree ("created_at");