CREATE TABLE "todos" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"title" text NOT NULL,
	"completed" boolean DEFAULT false NOT NULL
);
