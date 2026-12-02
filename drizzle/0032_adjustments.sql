CREATE TABLE "adjustment_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"adjustment_id" text NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_by" text DEFAULT '' NOT NULL,
	"conflict" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "adjustments" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text DEFAULT '' NOT NULL,
	"kind" text DEFAULT 'descuento' NOT NULL,
	"from_month" text DEFAULT '' NOT NULL,
	"data" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rev" bigint DEFAULT nextval('sync_rev') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text DEFAULT '' NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "adjustment_versions_record_idx" ON "adjustment_versions" USING btree ("adjustment_id","version");--> statement-breakpoint
CREATE INDEX "adjustments_rev_idx" ON "adjustments" USING btree ("rev");--> statement-breakpoint
CREATE INDEX "adjustments_client_idx" ON "adjustments" USING btree ("client_id");