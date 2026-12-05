ALTER TABLE "outages" ADD COLUMN "cause" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "ticket" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "scope" text DEFAULT 'sitio' NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "tower_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "client_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "created_by" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "updated_by" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "credited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "credited_by" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outages" ADD COLUMN "credited_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "outages_started_idx" ON "outages" USING btree ("started_at");