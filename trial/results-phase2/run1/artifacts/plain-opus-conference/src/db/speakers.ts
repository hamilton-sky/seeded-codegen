import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const speakers = pgTable(
  "speakers",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    bio: text("bio"),
    website: text("website"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("speakers_email_lower_idx").on(sql`lower(${t.email})`)],
);

export type SpeakerRow = typeof speakers.$inferSelect;
