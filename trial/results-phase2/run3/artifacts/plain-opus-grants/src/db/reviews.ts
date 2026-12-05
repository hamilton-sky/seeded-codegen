import { integer, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import { proposals } from "./proposals.ts";

export const reviews = pgTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    seq: serial("seq").notNull(),
    proposalId: text("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    /** The user name of the reviewer who scored. */
    reviewerId: text("reviewer_id").notNull(),
    score: integer("score").notNull(),
    comments: text("comments"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("reviews_proposal_reviewer").on(t.proposalId, t.reviewerId)],
);
