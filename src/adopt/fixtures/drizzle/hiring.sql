-- drizzle-kit 0.31.11 'generate' output for targets/hiring/spec.json (generator renderBackend), unedited below this line.
-- spec-sha256: 3dcf553b7e82e9c65de465d789521e02d38b63244a50339aa2989f756c791e98
CREATE TABLE "openings" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"department" text NOT NULL,
	"location" text NOT NULL,
	"headcount" integer DEFAULT 1 NOT NULL,
	"closes_on" text,
	"status" text DEFAULT 'open' NOT NULL,
	CONSTRAINT "openings_headcount_min" CHECK ("openings"."headcount" >= 1)
);
--> statement-breakpoint
CREATE TABLE "candidates" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"source" text NOT NULL,
	"phone" text,
	CONSTRAINT "candidates_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cover_note" text,
	"opening_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"stage" text DEFAULT 'applied' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interviews" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"score" integer NOT NULL,
	"passed" boolean NOT NULL,
	"notes" text,
	"application_id" text NOT NULL,
	"interviewer_id" text NOT NULL,
	CONSTRAINT "interviews_score_min" CHECK ("interviews"."score" >= 1),
	CONSTRAINT "interviews_score_max" CHECK ("interviews"."score" <= 5)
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
ALTER TABLE "applications" ADD CONSTRAINT "applications_opening_id_openings_id_fk" FOREIGN KEY ("opening_id") REFERENCES "public"."openings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;
