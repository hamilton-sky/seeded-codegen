import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { openings } from "./openings.ts";
import { candidates } from "./candidates.ts";

export const applications = pgTable("applications", {
  id: text("id").primaryKey(),
  openingId: text("opening_id")
    .notNull()
    .references(() => openings.id),
  candidateId: text("candidate_id")
    .notNull()
    .references(() => candidates.id, { onDelete: "cascade" }),
  coverNote: text("cover_note"),
  stage: text("stage").notNull().default("applied"),
  offerMade: boolean("offer_made").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
