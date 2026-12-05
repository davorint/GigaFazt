CREATE TABLE "purchase_order_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"purchase_order_id" text NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_by" text DEFAULT '' NOT NULL,
	"conflict" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"stage" text DEFAULT 'solicitada' NOT NULL,
	"supplier_id" text DEFAULT '' NOT NULL,
	"data" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rev" bigint DEFAULT nextval('sync_rev') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text DEFAULT '' NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "purchase_order_versions_record_idx" ON "purchase_order_versions" USING btree ("purchase_order_id","version");--> statement-breakpoint
CREATE INDEX "purchase_orders_rev_idx" ON "purchase_orders" USING btree ("rev");