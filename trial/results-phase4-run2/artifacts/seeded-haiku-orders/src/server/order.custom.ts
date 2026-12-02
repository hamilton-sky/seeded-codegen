// Hand-written rules for Order: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { Order } from "../db/order-schema.ts";
import { orders } from "../db/order-schema.ts";
import { orderLines } from "../db/order-line-schema.ts";
import { products } from "../db/product-schema.ts";
import type { CreateOrder } from "../shared/order.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /orders after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateOrder, _ctx: HookContext): Promise<CreateOrder> {
  // status and total are never taken from the request: every new order starts draft with a total of 0.
  return { customer: input.customer, status: "draft", total: 0 };
}

/** Writes the order's status (and total, when given) and returns the row the database gives back. */
async function writeOrder(
  ctx: HookContext,
  id: string,
  values: { status: "draft" | "placed" | "cancelled"; total?: number },
): Promise<Order> {
  const rows = await ctx.db.update(orders).set(values).where(eq(orders.id, id)).returning();
  const updated = rows[0];
  if (!updated) throw new HttpError(404, "not found");
  return updated;
}

/**
 * POST /orders/:id/place ("Place"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns.
 */
export async function place(row: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  if (row.status !== "draft") throw new HttpError(409, "only a draft order can be placed");

  const lines = await ctx.db.select().from(orderLines).where(eq(orderLines.orderId, row.id));
  if (lines.length === 0) throw new HttpError(409, "an order with no lines cannot be placed");

  // Add up what the order takes of each product, across all its lines.
  const need = new Map<string, number>();
  for (const line of lines) {
    need.set(line.productId, (need.get(line.productId) ?? 0) + line.quantity);
  }

  // Check every product first, then write. A throw here undoes everything this action has written.
  let total = 0;
  const picked: { id: string; stock: number; quantity: number }[] = [];
  for (const [productId, quantity] of need) {
    const [product] = await ctx.db.select().from(products).where(eq(products.id, productId));
    if (!product) throw new HttpError(409, "a product on this order no longer exists");
    if (product.stock < quantity) {
      throw new HttpError(409, `not enough stock of ${product.name}`);
    }
    picked.push({ id: product.id, stock: product.stock, quantity });
    total += quantity * product.price;
  }

  for (const item of picked) {
    await ctx.db.update(products).set({ stock: item.stock - item.quantity }).where(eq(products.id, item.id));
  }

  return writeOrder(ctx, row.id, { status: "placed", total });
}

/**
 * POST /orders/:id/cancel ("Cancel"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns.
 */
export async function cancel(row: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  if (row.status === "cancelled") throw new HttpError(409, "the order is already cancelled");

  if (row.status === "placed") {
    // Put back what the order took from each product.
    const lines = await ctx.db.select().from(orderLines).where(eq(orderLines.orderId, row.id));
    for (const line of lines) {
      const [product] = await ctx.db.select().from(products).where(eq(products.id, line.productId));
      if (!product) continue;
      await ctx.db
        .update(products)
        .set({ stock: product.stock + line.quantity })
        .where(eq(products.id, product.id));
    }
  }

  return writeOrder(ctx, row.id, { status: "cancelled" });
}
