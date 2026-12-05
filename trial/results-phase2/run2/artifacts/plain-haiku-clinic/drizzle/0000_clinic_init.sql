CREATE TABLE "practitioners" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"specialty" text NOT NULL,
	"phone" text NOT NULL,
	CONSTRAINT "practitioners_specialty_check" CHECK ("specialty" IN ('physio', 'dental', 'general'))
);
--> statement-breakpoint
CREATE TABLE "patients" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"notes" varchar(2000)
);
--> statement-breakpoint
CREATE TABLE "appointments" (
	"id" text PRIMARY KEY NOT NULL,
	"practitioner_id" text NOT NULL,
	"patient_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"minutes" integer NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"reason" varchar(500),
	"status" text NOT NULL,
	"booked_by" text NOT NULL,
	CONSTRAINT "appointments_minutes_check" CHECK ("minutes" IN (15, 30, 45, 60)),
	CONSTRAINT "appointments_status_check" CHECK ("status" IN ('booked', 'arrived', 'done', 'cancelled', 'no-show'))
);
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_practitioner_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "practitioners"("id");
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "patients"("id");
