-- drizzle-kit 0.31.11 'generate' output for targets/claims/spec.json (generator renderBackend), unedited below this line.
-- spec-sha256: c1d67c0db5eee5e5211d98d86bfde7e33c561b5895957467bfbf296fc46b6eb1
CREATE TABLE "policies" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"holder" text NOT NULL,
	"product" text NOT NULL,
	"coverage_limit" double precision NOT NULL,
	CONSTRAINT "policies_number_unique" UNIQUE("number"),
	CONSTRAINT "policies_coverage_limit_min" CHECK ("policies"."coverage_limit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"summary" text NOT NULL,
	"cause" text NOT NULL,
	"incident_date" text NOT NULL,
	"file_by" text,
	"policy_id" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"claimant_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_items" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"description" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit_price" double precision NOT NULL,
	"claim_id" text NOT NULL,
	"added_by" text NOT NULL,
	"amount" double precision GENERATED ALWAYS AS (("quantity" * "unit_price")) STORED,
	CONSTRAINT "claim_items_quantity_min" CHECK ("claim_items"."quantity" >= 1),
	CONSTRAINT "claim_items_unit_price_min" CHECK ("claim_items"."unit_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recommendation" text NOT NULL,
	"amount" double precision NOT NULL,
	"note" text,
	"claim_id" text NOT NULL,
	"adjuster_id" text NOT NULL,
	CONSTRAINT "assessments_amount_min" CHECK ("assessments"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "codegen_webhook_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"webhook" text NOT NULL,
	"event" text NOT NULL,
	"payload" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"delivered_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_policy_id_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."policies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_items" ADD CONSTRAINT "claim_items_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;
