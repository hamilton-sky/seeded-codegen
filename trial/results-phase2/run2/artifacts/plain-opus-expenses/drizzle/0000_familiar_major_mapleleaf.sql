CREATE TABLE "cost_centres" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"budget_cents" integer NOT NULL,
	CONSTRAINT "cost_centres_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"cost_centre_id" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"spent_on" text NOT NULL,
	"notes" text,
	"receipt" text,
	"status" text NOT NULL,
	"claimant_id" text NOT NULL,
	"approved_by" text
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"content_type" text NOT NULL,
	"data" text NOT NULL,
	"uploaded_by" text
);
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_cost_centre_id_cost_centres_id_fk" FOREIGN KEY ("cost_centre_id") REFERENCES "public"."cost_centres"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_cost_centre_idx" ON "expenses" USING btree ("cost_centre_id");--> statement-breakpoint
CREATE INDEX "expenses_status_idx" ON "expenses" USING btree ("status");