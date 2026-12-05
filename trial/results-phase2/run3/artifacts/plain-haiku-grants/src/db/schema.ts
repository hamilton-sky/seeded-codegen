import { integer, pgTable, serial, text, unique } from "drizzle-orm/pg-core";

export const organisations = pgTable("organisations", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  name: text("name").notNull().unique(),
  website: text("website"),
});

export const reviewers = pgTable("reviewers", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  userName: text("user_name").notNull().unique(),
  fullName: text("full_name").notNull(),
  organisationId: text("organisation_id")
    .notNull()
    .references(() => organisations.id),
});

export const proposals = pgTable("proposals", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  organisationId: text("organisation_id")
    .notNull()
    .references(() => organisations.id),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull(),
  applicantId: text("applicant_id").notNull(),
});

export const reviews = pgTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    seq: serial("seq").notNull(),
    proposalId: text("proposal_id")
      .notNull()
      .references(() => proposals.id),
    score: integer("score").notNull(),
    comments: text("comments"),
    reviewerId: text("reviewer_id").notNull(),
  },
  (t) => [unique("reviews_proposal_reviewer").on(t.proposalId, t.reviewerId)],
);
