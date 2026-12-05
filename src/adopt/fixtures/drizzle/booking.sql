-- drizzle-kit 0.31.11 'generate' output for targets/booking/spec.json (generator renderBackend), unedited below this line.
-- spec-sha256: f1e4930252e5305c2a810fffd0078866ccf6e089ec32466487c4b86ab8746b50
CREATE TABLE "rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"start" text NOT NULL,
	"end" text NOT NULL,
	"room_id" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;
