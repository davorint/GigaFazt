CREATE TABLE "router_hw" (
	"router_id" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"cpu" integer NOT NULL,
	"mem_used" bigint NOT NULL,
	"mem_total" bigint NOT NULL,
	"hdd_used" bigint NOT NULL,
	"hdd_total" bigint NOT NULL,
	"uptime" bigint,
	"temp" double precision,
	"volt" double precision
);
--> statement-breakpoint
CREATE TABLE "router_hw_hourly" (
	"router_id" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"cpu_avg" double precision NOT NULL,
	"cpu_max" integer NOT NULL,
	"mem_used" bigint NOT NULL,
	"mem_total" bigint NOT NULL,
	"hdd_used" bigint NOT NULL,
	"hdd_total" bigint NOT NULL,
	"temp_max" double precision,
	"volt_min" double precision
);
--> statement-breakpoint
CREATE TABLE "router_if_5m" (
	"router_id" text NOT NULL,
	"name" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"rx" bigint DEFAULT 0 NOT NULL,
	"tx" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "router_if_hourly" (
	"router_id" text NOT NULL,
	"name" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"rx" bigint DEFAULT 0 NOT NULL,
	"tx" bigint DEFAULT 0 NOT NULL,
	"rx_peak" bigint DEFAULT 0 NOT NULL,
	"tx_peak" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "router_ifaces" (
	"router_id" text NOT NULL,
	"name" text NOT NULL,
	"rx_last" bigint DEFAULT 0 NOT NULL,
	"tx_last" bigint DEFAULT 0 NOT NULL,
	"running" boolean DEFAULT false NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "router_tunnels" ADD COLUMN "last_handshake" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "router_tunnels" ADD COLUMN "handshake_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "router_hw_pk" ON "router_hw" USING btree ("router_id","bucket");--> statement-breakpoint
CREATE INDEX "router_hw_bucket_idx" ON "router_hw" USING btree ("bucket");--> statement-breakpoint
CREATE UNIQUE INDEX "router_hw_hourly_pk" ON "router_hw_hourly" USING btree ("router_id","hour");--> statement-breakpoint
CREATE INDEX "router_hw_hourly_hour_idx" ON "router_hw_hourly" USING btree ("hour");--> statement-breakpoint
CREATE UNIQUE INDEX "router_if_5m_pk" ON "router_if_5m" USING btree ("router_id","name","bucket");--> statement-breakpoint
CREATE INDEX "router_if_5m_bucket_idx" ON "router_if_5m" USING btree ("bucket");--> statement-breakpoint
CREATE UNIQUE INDEX "router_if_hourly_pk" ON "router_if_hourly" USING btree ("router_id","name","hour");--> statement-breakpoint
CREATE INDEX "router_if_hourly_hour_idx" ON "router_if_hourly" USING btree ("hour");--> statement-breakpoint
CREATE UNIQUE INDEX "router_ifaces_pk" ON "router_ifaces" USING btree ("router_id","name");