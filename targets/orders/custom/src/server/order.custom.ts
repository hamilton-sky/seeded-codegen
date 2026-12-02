// Hand-written rules for Order: the effects of its two transitions. The spec holds the rest: the status and its moves
// (place: draft -> placed with at least one line; cancel: draft or placed -> cancelled), the total only the server sets,
// and order lines only while the order is a draft. Each effect runs in the transition's transaction (ctx.db), so a
// throw undoes the move and whatever the effect wrote.
import { eq, inArray, sql } from "drizzle-orm";
import { orderLines } from "../db/order-line-schema.ts";
import { orders, type Order } from "../db/order-schema.ts";
import { products } from "../db/product-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** The order's quantity of each product (by product id), its lines for that product added together. */
async function quantities(orderId: string, ctx: HookContext): Promise<Map<string, number>> {
  const lines = await ctx.db.select({ productId: orderLines.productId, quantity: orderLines.quantity }).from(orderLines).where(eq(orderLines.orderId, orderId));
  const wanted = new Map<string, number>();
  for (const l of lines) wanted.set(l.productId, (wanted.get(l.productId) ?? 0) + l.quantity);
  return wanted;
}

/**
 * place: every product's stock is checked before anything is written, so a short product is a 409 that changes
 * nothing (the move is undone with it). Then each product's stock goes down by the order's quantity of it, and the
 * order's total becomes the sum at today's prices.
 */
export async function place(row: Order, _before: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  const wanted = await quantities(row.id, ctx);
  const stocked = await ctx.db.select().from(products).where(inArray(products.id, [...wanted.keys()]));
  let total = 0;
  for (const p of stocked) {
    const quantity = wanted.get(p.id)!;
    if (p.stock < quantity) throw new HttpError(409, `not enough ${p.name}: ${p.stock} in stock, the order wants ${quantity}`);
    total += quantity * p.price;
  }
  for (const p of stocked) await ctx.db.update(products).set({ stock: sql`${products.stock} - ${wanted.get(p.id)!}` }).where(eq(products.id, p.id));
  const [placed] = await ctx.db.update(orders).set({ total }).where(eq(orders.id, row.id)).returning();
  if (!placed) throw new HttpError(404, "Order not found");
  return placed;
}

/** cancel: a placed order gives each product back what it took; a draft one has nothing to give back. */
export async function cancel(row: Order, before: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  if (before.status === "placed") {
    for (const [productId, quantity] of await quantities(row.id, ctx)) {
      await ctx.db.update(products).set({ stock: sql`${products.stock} + ${quantity}` }).where(eq(products.id, productId));
    }
  }
  return row;
}
