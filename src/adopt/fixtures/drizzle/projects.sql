-- drizzle-kit 0.31.11 'generate' output for targets/projects/spec.json (generator renderBackend), unedited below this line.
-- spec-sha256: 8c97c76c124dd9c43cba71472b0fb773336f9530bfbb6a63cf3b6e60761c8e8c
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"project_id" text NOT NULL,
	"status" text DEFAULT 'todo' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;
