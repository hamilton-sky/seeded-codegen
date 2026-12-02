// Hand-written rules for OrderLine: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { OrderLine } from "../db/order-line-schema.ts";
import { orders } from "../db/order-schema.ts";
import { products } from "../db/product-schema.ts";
import type { CreateOrderLine } from "../shared/order-line.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * POST /order-lines: the order and the product must exist (400 otherwise), and the order must still be draft
 * (409 otherwise).
 */
export async function beforeCreate(input: CreateOrderLine, ctx: HookContext): Promise<CreateOrderLine> {
  const [order] = await ctx.db.select().from(orders).where(eq(orders.id, input.orderId));
  if (!order) throw new HttpError(400, `order ${input.orderId} does not exist`);
  const [product] = await ctx.db.select().from(products).where(eq(products.id, input.productId));
  if (!product) throw new HttpError(400, `product ${input.productId} does not exist`);
  if (order.status !== "draft") {
    throw new HttpError(409, `order is ${order.status}: lines can only be added to a draft order`);
  }
  return input;
}

/** DELETE /order-lines/:id: only while the line's order is draft (409 otherwise). */
export async function beforeDelete(row: OrderLine, ctx: HookContext): Promise<void> {
  const [order] = await ctx.db.select().from(orders).where(eq(orders.id, row.orderId));
  if (order && order.status !== "draft") {
    throw new HttpError(409, `order is ${order.status}: lines can only be removed from a draft order`);
  }
}
