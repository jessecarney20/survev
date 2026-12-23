CREATE TABLE "market_offers" (
	"id" serial PRIMARY KEY NOT NULL,
	"seller_id" text NOT NULL,
	"item" text NOT NULL,
	"price" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "market_offers_price" CHECK ("market_offers"."price" > 0)
);
--> statement-breakpoint
CREATE TABLE "market_sales" (
	"id" serial PRIMARY KEY NOT NULL,
	"item" text NOT NULL,
	"price" integer NOT NULL,
	"fee" integer NOT NULL,
	"seller_id" text,
	"buyer_id" text,
	"fresh" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "market_offers" ADD CONSTRAINT "market_offers_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "market_sales" ADD CONSTRAINT "market_sales_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "market_sales" ADD CONSTRAINT "market_sales_buyer_id_users_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_market_offers_seller_item" ON "market_offers" USING btree ("seller_id","item");--> statement-breakpoint
CREATE INDEX "idx_market_offers_item" ON "market_offers" USING btree ("item","price");--> statement-breakpoint
CREATE INDEX "idx_market_sales_item" ON "market_sales" USING btree ("item","id");--> statement-breakpoint
CREATE INDEX "idx_market_sales_seller" ON "market_sales" USING btree ("seller_id","id");