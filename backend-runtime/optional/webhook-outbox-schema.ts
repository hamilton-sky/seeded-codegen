// The webhook outbox: one row per event per webhook, written in the same transaction as the change it reports and
// sent later by deliverWebhooks (src/server/events.ts). Copied as is into a generated app (src/db/webhook-outbox-schema.ts)
// only when the spec declares webhooks.
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createdAt, id } from "./columns.ts";

export const codegenWebhookOutbox = pgTable("codegen_webhook_outbox", {
  id: id(),
  createdAt: createdAt(),
  /** The webhook's name in the spec. */
  webhook: text("webhook").notNull(),
  /** "<Resource>.<event>". */
  event: text("event").notNull(),
  /** The exact JSON body sent (and signed). */
  payload: text("payload").notNull(),
  /** pending, delivered or failed (gave up after the last attempt). */
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
});

export type WebhookDelivery = typeof codegenWebhookOutbox.$inferSelect;
