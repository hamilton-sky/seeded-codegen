// Hand-written rules for OrderLine: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { OrderLine } from "../db/order-line-schema.ts";
import { orderLines } from "../db/order-line-schema.ts";
import { orders } from "../db/order-schema.ts";
import { products } from "../db/product-schema.ts";
import type { CreateOrderLine } from "../shared/order-line.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /order-lines after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateOrderLine, ctx: HookContext): Promise<CreateOrderLine> {
  const [order] = await ctx.db.select().from(orders).where(eq(orders.id, input.orderId));
  if (!order) throw new HttpError(400, "bad request: the order does not exist");

  const [product] = await ctx.db.select().from(products).where(eq(products.id, input.productId));
  if (!product) throw new HttpError(400, "bad request: the product does not exist");

  if (order.status !== "draft") throw new HttpError(409, "lines can only be added to a draft order");

  return input;
}

/**
 * Runs on DELETE /order-lines/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: OrderLine, ctx: HookContext): Promise<void> {
  const [order] = await ctx.db.select().from(orders).where(eq(orders.id, row.orderId));
  if (order && order.status !== "draft") throw new HttpError(409, "lines can only be deleted from a draft order");
}
