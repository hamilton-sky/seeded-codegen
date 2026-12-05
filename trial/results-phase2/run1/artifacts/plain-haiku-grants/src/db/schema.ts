import { bigint, integer, pgTable, text } from "drizzle-orm/pg-core";

export const organisations = pgTable("organisations", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  website: text("website"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const reviewers = pgTable("reviewers", {
  id: text("id").primaryKey(),
  userName: text("user_name").notNull().unique(),
  fullName: text("full_name").notNull(),
  organisationId: text("organisation_id").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const proposals = pgTable("proposals", {
  id: text("id").primaryKey(),
  organisationId: text("organisation_id").notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull(),
  applicantId: text("applicant_id").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const reviews = pgTable("reviews", {
  id: text("id").primaryKey(),
  proposalId: text("proposal_id").notNull(),
  reviewerId: text("reviewer_id").notNull(),
  score: integer("score").notNull(),
  comments: text("comments"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});
