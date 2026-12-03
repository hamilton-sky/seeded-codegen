import { pgTable, text } from "drizzle-orm/pg-core";

export const applications = pgTable("applications", {
  id: text("id").primaryKey(),
  openingId: text("opening_id").notNull(),
  candidateId: text("candidate_id").notNull(),
  coverNote: text("cover_note"),
  stage: text("stage").notNull(),
  // Set when an offer is made; locks interview write-ups even after a later rejection.
  offeredAt: text("offered_at"),
  createdAt: text("created_at").notNull(),
});
