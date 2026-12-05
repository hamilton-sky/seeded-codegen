import type { workOrders } from "../db/schema.ts";

/** A work order row as read with its comment count. */
export type Row = typeof workOrders.$inferSelect & { commentCount: number };
