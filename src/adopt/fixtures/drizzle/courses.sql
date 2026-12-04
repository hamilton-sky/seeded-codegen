-- drizzle-kit 0.31.11 'generate' output for targets/courses/spec.json (generator renderBackend), unedited below this line.
-- spec-sha256: 3b61d1996ee8d700f9819ac9cb324326f9df197f230dd12cb8f99d3e81eeef86
CREATE TABLE "courses" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"department" text NOT NULL,
	"level" integer NOT NULL,
	"credits" integer NOT NULL,
	"capacity" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	CONSTRAINT "courses_code_unique" UNIQUE("code"),
	CONSTRAINT "courses_level_min" CHECK ("courses"."level" >= 100),
	CONSTRAINT "courses_level_max" CHECK ("courses"."level" <= 499),
	CONSTRAINT "courses_credits_min" CHECK ("courses"."credits" >= 1),
	CONSTRAINT "courses_credits_max" CHECK ("courses"."credits" <= 6),
	CONSTRAINT "courses_capacity_min" CHECK ("courses"."capacity" >= 1)
);
--> statement-breakpoint
CREATE TABLE "students" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"year" integer NOT NULL,
	CONSTRAINT "students_email_unique" UNIQUE("email"),
	CONSTRAINT "students_year_min" CHECK ("students"."year" >= 1),
	CONSTRAINT "students_year_max" CHECK ("students"."year" <= 4)
);
--> statement-breakpoint
CREATE TABLE "enrolments" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"course_id" text NOT NULL,
	"student_id" text NOT NULL,
	"status" text DEFAULT 'enrolled' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
