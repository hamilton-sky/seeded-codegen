CREATE TABLE "openings" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"department" text NOT NULL,
	"location" text NOT NULL,
	"headcount" integer NOT NULL,
	"closes_on" text,
	"status" text NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "candidates" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"source" text NOT NULL,
	"phone" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "candidates_email_idx" ON "candidates" USING btree ("email");
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" text PRIMARY KEY NOT NULL,
	"opening_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"cover_note" text,
	"stage" text NOT NULL,
	"offered_at" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interviews" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text NOT NULL,
	"score" integer NOT NULL,
	"passed" boolean NOT NULL,
	"notes" text,
	"interviewer_id" text NOT NULL,
	"created_at" text NOT NULL
);
