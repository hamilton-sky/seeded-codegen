import { doublePrecision, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Outbox of what we told the payments system (claim approved / claim paid). */
export const paymentNotices = pgTable("payment_notices", {
  id: text("id").primaryKey(),
  claimId: text("claim_id").notNull(),
  event: text("event").notNull(),
  amount: doublePrecision("amount").notNull(),
  payload: text("payload").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
