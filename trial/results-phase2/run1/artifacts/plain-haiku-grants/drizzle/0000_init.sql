CREATE TABLE "organisations" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"website" text,
	"created_at" bigint NOT NULL,
	CONSTRAINT "organisations_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "reviewers" (
	"id" text PRIMARY KEY NOT NULL,
	"user_name" text NOT NULL,
	"full_name" text NOT NULL,
	"organisation_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "reviewers_user_name_unique" UNIQUE("user_name")
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"organisation_id" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text NOT NULL,
	"applicant_id" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"proposal_id" text NOT NULL,
	"reviewer_id" text NOT NULL,
	"score" integer NOT NULL,
	"comments" text,
	"created_at" bigint NOT NULL
);
