import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { applications } from "./applications.ts";

export const interviews = pgTable("interviews", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id, { onDelete: "cascade" }),
  score: integer("score").notNull(),
  passed: boolean("passed").notNull(),
  notes: text("notes"),
  interviewerId: text("interviewer_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
