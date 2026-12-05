import { customType, date, integer, pgTable, text } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType() {
    return 'bytea';
  },
});

export const costCentres = pgTable('cost_centres', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  budgetCents: integer('budget_cents').notNull(),
});

export const files = pgTable('files', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  size: integer('size').notNull(),
  contentType: text('content_type').notNull(),
  data: bytea('data').notNull(),
});

export const expenses = pgTable('expenses', {
  id: text('id').primaryKey(),
  costCentreId: text('cost_centre_id')
    .notNull()
    .references(() => costCentres.id),
  description: text('description').notNull(),
  category: text('category').notNull(),
  amountCents: integer('amount_cents').notNull(),
  spentOn: date('spent_on', { mode: 'string' }).notNull(),
  notes: text('notes'),
  receiptId: text('receipt_id').references(() => files.id),
  status: text('status').notNull(),
  claimantId: text('claimant_id').notNull(),
  approvedBy: text('approved_by'),
});
