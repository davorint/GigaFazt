CREATE TABLE "install_readings" (
	"id" text PRIMARY KEY NOT NULL,
	"installation_id" text NOT NULL,
	"site_id" text NOT NULL,
	"node_id" text NOT NULL,
	"output" integer NOT NULL,
	"at" text DEFAULT 'salida' NOT NULL,
	"dbm" double precision,
	"wavelength" integer DEFAULT 1490 NOT NULL,
	"expected" double precision,
	"status" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"replaces_id" text DEFAULT '' NOT NULL,
	"photo_id" text DEFAULT '' NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"member" text DEFAULT '' NOT NULL,
	"member_id" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "install_videos" (
	"id" text PRIMARY KEY NOT NULL,
	"member" text DEFAULT '' NOT NULL,
	"member_id" text DEFAULT '' NOT NULL,
	"day" date NOT NULL,
	"installation_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"r2_key" text NOT NULL,
	"upload_id" text DEFAULT '' NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"mime" text DEFAULT 'video/mp4' NOT NULL,
	"size" bigint NOT NULL,
	"status" text DEFAULT 'subiendo' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "installation_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"installation_id" text NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_by" text DEFAULT '' NOT NULL,
	"conflict" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "installations" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text DEFAULT 'departamento' NOT NULL,
	"site_id" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'abierta' NOT NULL,
	"day" date,
	"data" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rev" bigint DEFAULT nextval('sync_rev') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text DEFAULT '' NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "install_readings_installation_idx" ON "install_readings" USING btree ("installation_id");--> statement-breakpoint
CREATE INDEX "install_readings_site_idx" ON "install_readings" USING btree ("site_id","node_id");--> statement-breakpoint
CREATE INDEX "install_videos_day_idx" ON "install_videos" USING btree ("day");--> statement-breakpoint
CREATE INDEX "installation_versions_record_idx" ON "installation_versions" USING btree ("installation_id","version");--> statement-breakpoint
CREATE INDEX "installations_rev_idx" ON "installations" USING btree ("rev");--> statement-breakpoint
CREATE INDEX "installations_site_idx" ON "installations" USING btree ("site_id");--> statement-breakpoint
CREATE FUNCTION "install_readings_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'install_readings is append-only'; END $$;--> statement-breakpoint
CREATE TRIGGER "install_readings_no_change" BEFORE UPDATE OR DELETE ON "install_readings" FOR EACH ROW EXECUTE FUNCTION "install_readings_append_only"();
