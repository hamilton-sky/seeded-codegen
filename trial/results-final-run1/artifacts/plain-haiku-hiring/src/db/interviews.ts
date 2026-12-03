import { boolean, integer, pgTable, text } from "drizzle-orm/pg-core";

export const interviews = pgTable("interviews", {
  id: text("id").primaryKey(),
  applicationId: text("application_id").notNull(),
  score: integer("score").notNull(),
  passed: boolean("passed").notNull(),
  notes: text("notes"),
  interviewerId: text("interviewer_id").notNull(),
  createdAt: text("created_at").notNull(),
});
