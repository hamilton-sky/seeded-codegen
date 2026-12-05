CREATE TABLE "people" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"email_key" text NOT NULL,
	"department" text NOT NULL,
	CONSTRAINT "people_email_key_unique" UNIQUE("email_key")
);
--> statement-breakpoint
CREATE TABLE "laptops" (
	"id" text PRIMARY KEY NOT NULL,
	"serial" text NOT NULL,
	"serial_key" text NOT NULL,
	"model" text NOT NULL,
	"purchased_on" date NOT NULL,
	"warranty_ends" date NOT NULL,
	"assigned_to_id" text,
	"status" text NOT NULL,
	CONSTRAINT "laptops_serial_key_unique" UNIQUE("serial_key")
);
--> statement-breakpoint
CREATE TABLE "licences" (
	"id" text PRIMARY KEY NOT NULL,
	"product" text NOT NULL,
	"vendor_url" text,
	"seats" integer NOT NULL,
	"expires_on" date
);
--> statement-breakpoint
CREATE TABLE "licence_seats" (
	"id" text PRIMARY KEY NOT NULL,
	"licence_id" text NOT NULL,
	"person_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "laptops" ADD CONSTRAINT "laptops_assigned_to_id_people_id_fk" FOREIGN KEY ("assigned_to_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "licence_seats" ADD CONSTRAINT "licence_seats_licence_id_licences_id_fk" FOREIGN KEY ("licence_id") REFERENCES "public"."licences"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "licence_seats" ADD CONSTRAINT "licence_seats_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "licence_seats_licence_person_idx" ON "licence_seats" USING btree ("licence_id","person_id");
