import { sql } from "drizzle-orm";
import { pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

export const speakers = pgTable(
  "speakers",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    bio: text("bio"),
    website: text("website"),
  },
  (t) => [uniqueIndex("speakers_email_lower_idx").on(sql`lower(${t.email})`)],
);

export type SpeakerRow = typeof speakers.$inferSelect;
