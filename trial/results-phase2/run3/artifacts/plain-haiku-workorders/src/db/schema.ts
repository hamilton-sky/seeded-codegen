import { customType, index, integer, pgSequence, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const workOrderNumberSeq = pgSequence('work_order_number_seq');

export const locations = pgTable('locations', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  floor: integer('floor').notNull(),
});

export const files = pgTable('files', {
  id: text('id').primaryKey(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  data: bytea('data').notNull(),
  createdAt: instant('created_at').notNull(),
});

export const workOrders = pgTable(
  'work_orders',
  {
    id: text('id').primaryKey(),
    number: text('number').notNull().unique(),
    locationId: text('location_id')
      .notNull()
      .references(() => locations.id),
    title: text('title').notNull(),
    details: text('details'),
    priority: text('priority').notNull(),
    photo: text('photo').references(() => files.id),
    status: text('status').notNull(),
    reportedBy: text('reported_by').notNull(),
    assigneeId: text('assignee_id'),
    createdAt: instant('created_at').notNull(),
    dueBy: instant('due_by').notNull(),
    closedAt: instant('closed_at'),
  },
  (t) => [index('work_orders_due_by_idx').on(t.dueBy), index('work_orders_status_idx').on(t.status)],
);

export const comments = pgTable(
  'comments',
  {
    id: text('id').primaryKey(),
    workOrderId: text('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    authorId: text('author_id').notNull(),
    createdAt: instant('created_at').notNull(),
  },
  (t) => [index('comments_work_order_idx').on(t.workOrderId)],
);
