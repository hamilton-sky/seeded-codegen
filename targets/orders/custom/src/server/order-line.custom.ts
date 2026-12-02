// Hand-written rules for OrderLine: the hooks the generated router calls.
// The orders target's rule (targets/orders/requests.md) that the spec cannot express: an order's lines are added and
// deleted only while the order is a draft.
import { eq } from "drizzle-orm";
import type { OrderLine } from "../db/order-line-schema.ts";
import { orders } from "../db/order-schema.ts";
import type { CreateOrderLine } from "../shared/order-line.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** The status of the order `orderId` names, or undefined when there is no such order. */
async function orderStatus(orderId: string, ctx: HookContext): Promise<string | undefined> {
  const [order] = await ctx.db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
  return order?.status;
}

/** Runs on POST /order-lines before the insert: the order must exist (else 400) and be a draft (else 409). */
export async function beforeCreate(input: CreateOrderLine, ctx: HookContext): Promise<CreateOrderLine> {
  const status = await orderStatus(input.orderId, ctx);
  if (status === undefined) throw new HttpError(400, "orderId does not match an existing row in orders");
  if (status !== "draft") throw new HttpError(409, `the order is ${status}; lines can be added only to a draft order`);
  return input;
}

/** Runs on DELETE /order-lines/:id before the delete: the line's order must be a draft (else 409). */
export async function beforeDelete(row: OrderLine, ctx: HookContext): Promise<void> {
  const status = await orderStatus(row.orderId, ctx);
  if (status !== "draft") throw new HttpError(409, `the order is ${status}; lines can be deleted only from a draft order`);
}
