import { doublePrecision, integer, pgTable, serial, text } from 'drizzle-orm/pg-core';

export const policies = pgTable('policies', {
  id: text('id').primaryKey(),
  seq: serial('seq').notNull(),
  number: text('number').notNull().unique(),
  holder: text('holder').notNull(),
  product: text('product').notNull(),
  coverageLimit: doublePrecision('coverage_limit').notNull(),
});

export const claims = pgTable('claims', {
  id: text('id').primaryKey(),
  seq: serial('seq').notNull(),
  policyId: text('policy_id').notNull().references(() => policies.id),
  summary: text('summary').notNull(),
  cause: text('cause').notNull(),
  incidentDate: text('incident_date').notNull(),
  fileBy: text('file_by'),
  status: text('status').notNull(),
  claimantId: text('claimant_id').notNull(),
});

export const claimItems = pgTable('claim_items', {
  id: text('id').primaryKey(),
  seq: serial('seq').notNull(),
  claimId: text('claim_id').notNull().references(() => claims.id, { onDelete: 'cascade' }),
  description: text('description').notNull(),
  quantity: integer('quantity').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
  amount: doublePrecision('amount').notNull(),
  addedBy: text('added_by').notNull(),
});

export const assessments = pgTable('assessments', {
  id: text('id').primaryKey(),
  seq: serial('seq').notNull(),
  claimId: text('claim_id').notNull().references(() => claims.id, { onDelete: 'cascade' }),
  recommendation: text('recommendation').notNull(),
  amount: doublePrecision('amount').notNull(),
  note: text('note'),
  adjusterId: text('adjuster_id').notNull(),
});
