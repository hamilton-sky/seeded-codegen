CREATE TABLE "policies" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"number" text NOT NULL,
	"holder" text NOT NULL,
	"product" text NOT NULL,
	"coverage_limit" double precision NOT NULL,
	CONSTRAINT "policies_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"policy_id" text NOT NULL,
	"summary" text NOT NULL,
	"cause" text NOT NULL,
	"incident_date" text NOT NULL,
	"file_by" text,
	"status" text NOT NULL,
	"claimant_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_items" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"claim_id" text NOT NULL,
	"description" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" double precision NOT NULL,
	"amount" double precision NOT NULL,
	"added_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"claim_id" text NOT NULL,
	"recommendation" text NOT NULL,
	"amount" double precision NOT NULL,
	"note" text,
	"adjuster_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_policy_id_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."policies"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "claim_items" ADD CONSTRAINT "claim_items_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;
