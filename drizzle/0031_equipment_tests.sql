CREATE TABLE "equipment_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"router_id" text,
	"role" text NOT NULL,
	"check_id" text NOT NULL,
	"verdict" text NOT NULL,
	"output" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "equipment_tests_check_idx" ON "equipment_tests" USING btree ("router_id","check_id","created_at");