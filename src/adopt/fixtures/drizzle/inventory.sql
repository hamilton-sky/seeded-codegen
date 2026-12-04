-- drizzle-kit 0.31.11 'generate' output for targets/inventory/spec.json (generator renderBackend), unedited below this line.
-- spec-sha256: 4c291c86079bc44893c4db355399c396576213d5b9c77addd4ed5fd1fc5a267c
CREATE TABLE "items" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"quantity" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	CONSTRAINT "items_sku_unique" UNIQUE("sku"),
	CONSTRAINT "items_quantity_min" CHECK ("items"."quantity" >= 0)
);

