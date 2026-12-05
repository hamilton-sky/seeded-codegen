CREATE TABLE "organisations" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"name" text NOT NULL,
	"website" text,
	CONSTRAINT "organisations_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "reviewers" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"user_name" text NOT NULL,
	"full_name" text NOT NULL,
	"organisation_id" text NOT NULL,
	CONSTRAINT "reviewers_user_name_unique" UNIQUE("user_name")
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"organisation_id" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text NOT NULL,
	"applicant_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"proposal_id" text NOT NULL,
	"score" integer NOT NULL,
	"comments" text,
	"reviewer_id" text NOT NULL,
	CONSTRAINT "reviews_proposal_reviewer" UNIQUE("proposal_id","reviewer_id")
);
--> statement-breakpoint
ALTER TABLE "reviewers" ADD CONSTRAINT "reviewers_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE no action ON UPDATE no action;
