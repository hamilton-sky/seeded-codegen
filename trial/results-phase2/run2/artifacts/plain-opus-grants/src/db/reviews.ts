import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { proposals } from "./proposals.ts";

export const reviews = pgTable("reviews", {
  id: text("id").primaryKey(),
  proposalId: text("proposal_id")
    .notNull()
    .references(() => proposals.id, { onDelete: "cascade" }),
  score: integer("score").notNull(),
  comments: text("comments"),
  reviewerId: text("reviewer_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
