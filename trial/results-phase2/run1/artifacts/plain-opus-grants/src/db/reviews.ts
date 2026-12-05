import { integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { proposals } from "./proposals.ts";

export const reviews = pgTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    proposalId: text("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    reviewerId: text("reviewer_id").notNull(),
    score: integer("score").notNull(),
    comments: text("comments"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("reviews_proposal_reviewer_unique").on(t.proposalId, t.reviewerId)],
);
