CREATE TABLE "managed_device_state" (
	"site_id" text NOT NULL,
	"device_id" text NOT NULL,
	"ip" text DEFAULT '' NOT NULL,
	"up" boolean DEFAULT true NOT NULL,
	"misses" integer DEFAULT 0 NOT NULL,
	"rtt" double precision,
	"loss" double precision,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_files" (
	"id" text PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"change_id" text NOT NULL,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"bytes" "bytea",
	"blob_path" text DEFAULT '' NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_by" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_pings_5m" (
	"site_id" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_pings_hourly" (
	"site_id" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_secret_views" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"secret_id" text NOT NULL,
	"site_id" text NOT NULL,
	"member" text DEFAULT '' NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_hash" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_secrets" (
	"id" text PRIMARY KEY NOT NULL,
	"site_id" text NOT NULL,
	"slot_id" text NOT NULL,
	"label" text NOT NULL,
	"user_sealed" text DEFAULT '' NOT NULL,
	"pass_sealed" text NOT NULL,
	"extra_sealed" text DEFAULT '' NOT NULL,
	"replaces_id" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "managed_seen" (
	"site_id" text NOT NULL,
	"mac" text NOT NULL,
	"ip" text DEFAULT '' NOT NULL,
	"iface" text DEFAULT '' NOT NULL,
	"host" text DEFAULT '' NOT NULL,
	"identity" text DEFAULT '' NOT NULL,
	"platform" text DEFAULT '' NOT NULL,
	"neighbor" boolean DEFAULT false NOT NULL,
	"static" boolean DEFAULT false NOT NULL,
	"first_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_site_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"managed_site_id" text NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_by" text DEFAULT '' NOT NULL,
	"conflict" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "managed_sites" (
	"id" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'activa' NOT NULL,
	"data" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rev" bigint DEFAULT nextval('sync_rev') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text DEFAULT '' NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "staff_peers" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"member" text DEFAULT '' NOT NULL,
	"n" integer NOT NULL,
	"public_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "routers" ADD COLUMN "managed_site_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "managed_device_state_pk" ON "managed_device_state" USING btree ("site_id","device_id");--> statement-breakpoint
CREATE INDEX "managed_files_site_idx" ON "managed_files" USING btree ("site_id");--> statement-breakpoint
CREATE UNIQUE INDEX "managed_pings_5m_pk" ON "managed_pings_5m" USING btree ("site_id","bucket");--> statement-breakpoint
CREATE UNIQUE INDEX "managed_pings_hourly_pk" ON "managed_pings_hourly" USING btree ("site_id","hour");--> statement-breakpoint
CREATE INDEX "managed_secret_views_at_idx" ON "managed_secret_views" USING btree ("at");--> statement-breakpoint
CREATE INDEX "managed_secrets_slot_idx" ON "managed_secrets" USING btree ("site_id","slot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "managed_seen_pk" ON "managed_seen" USING btree ("site_id","mac");--> statement-breakpoint
CREATE INDEX "managed_site_versions_record_idx" ON "managed_site_versions" USING btree ("managed_site_id","version");--> statement-breakpoint
CREATE INDEX "managed_sites_rev_idx" ON "managed_sites" USING btree ("rev");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_peers_n_idx" ON "staff_peers" USING btree ("n");--> statement-breakpoint
CREATE FUNCTION "managed_secrets_keep"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF TG_OP = 'UPDATE' AND OLD.retired_at IS NULL AND NEW.retired_at IS NOT NULL AND (NEW.id, NEW.site_id, NEW.slot_id, NEW.label, NEW.user_sealed, NEW.pass_sealed, NEW.extra_sealed, NEW.replaces_id, NEW.reason, NEW.created_at, NEW.created_by) IS NOT DISTINCT FROM (OLD.id, OLD.site_id, OLD.slot_id, OLD.label, OLD.user_sealed, OLD.pass_sealed, OLD.extra_sealed, OLD.replaces_id, OLD.reason, OLD.created_at, OLD.created_by) THEN RETURN NEW; END IF; RAISE EXCEPTION 'managed_secrets keeps every version'; END $$;--> statement-breakpoint
CREATE TRIGGER "managed_secrets_no_change" BEFORE UPDATE OR DELETE ON "managed_secrets" FOR EACH ROW EXECUTE FUNCTION "managed_secrets_keep"();
