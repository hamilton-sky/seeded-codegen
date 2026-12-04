-- drizzle-kit 0.31.11 'generate' output for targets/freight/spec.json (generator renderBackend), unedited below this line.
-- spec-sha256: 3348db6f534d542c77d2630e13c41db1c17cf75a088d63d07a55798df692cb80
CREATE TABLE "trucks" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plate" text NOT NULL,
	"capacity_kg" double precision NOT NULL,
	"status" text DEFAULT 'available' NOT NULL,
	CONSTRAINT "trucks_plate_unique" UNIQUE("plate"),
	CONSTRAINT "trucks_capacity_kg_min" CHECK ("trucks"."capacity_kg" >= 1)
);
--> statement-breakpoint
CREATE TABLE "shipments" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reference" text NOT NULL,
	"origin" text NOT NULL,
	"destination" text NOT NULL,
	"priority" text DEFAULT 'standard' NOT NULL,
	"truck_id" text NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	CONSTRAINT "shipments_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "packages" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"label" text NOT NULL,
	"weight_kg" double precision NOT NULL,
	"length_cm" double precision NOT NULL,
	"width_cm" double precision NOT NULL,
	"height_cm" double precision NOT NULL,
	"fragile" boolean DEFAULT false NOT NULL,
	"shipment_id" text NOT NULL,
	"volume_m3" double precision GENERATED ALWAYS AS (((("length_cm" * "width_cm") * "height_cm") / 1000000)) STORED,
	CONSTRAINT "packages_weight_kg_min" CHECK ("packages"."weight_kg" >= 0),
	CONSTRAINT "packages_length_cm_min" CHECK ("packages"."length_cm" >= 1),
	CONSTRAINT "packages_width_cm_min" CHECK ("packages"."width_cm" >= 1),
	CONSTRAINT "packages_height_cm_min" CHECK ("packages"."height_cm" >= 1)
);
--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_truck_id_trucks_id_fk" FOREIGN KEY ("truck_id") REFERENCES "public"."trucks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packages" ADD CONSTRAINT "packages_shipment_id_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE cascade ON UPDATE no action;
