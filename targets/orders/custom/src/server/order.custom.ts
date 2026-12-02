// Hand-written rules for Order: the hooks the generated router calls and the handlers of its custom actions.
// The orders target's rules (targets/orders/requests.md) that the spec cannot express: a status and a total only the
// server sets, placing (stock taken from every product of the order, the total worked out) and cancelling (a placed
// order's stock given back). Each runs in one transaction (ctx.db), so a throw undoes whatever it wrote.
import { eq, inArray, sql } from "drizzle-orm";
import { orderLines } from "../db/order-line-schema.ts";
import { orders, type Order } from "../db/order-schema.ts";
import { products } from "../db/product-schema.ts";
import type { CreateOrder } from "../shared/order.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Runs on POST /orders before the insert. A client `status` or `total` is ignored: every new order is a draft at 0. */
export async function beforeCreate(input: CreateOrder, _ctx: HookContext): Promise<CreateOrder> {
  return { ...input, status: "draft", total: 0 };
}

/** The order's quantity of each product (by product id), its lines for that product added together. */
async function quantities(orderId: string, ctx: HookContext): Promise<Map<string, number>> {
  const lines = await ctx.db
    .select({ productId: orderLines.productId, quantity: orderLines.quantity })
    .from(orderLines)
    .where(eq(orderLines.orderId, orderId));
  const wanted = new Map<string, number>();
  for (const l of lines) wanted.set(l.productId, (wanted.get(l.productId) ?? 0) + l.quantity);
  return wanted;
}

/**
 * POST /orders/:id/place: only a draft order with at least one line (else 409). Every product's stock is checked
 * before anything is written, so a short product is a 409 that changes nothing. Then each product's stock goes down
 * by the order's quantity of it, and the order becomes placed with its total at today's prices.
 */
export async function place(row: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  if (row.status !== "draft") throw new HttpError(409, `the order is ${row.status}; only a draft order can be placed`);
  const wanted = await quantities(row.id, ctx);
  if (wanted.size === 0) throw new HttpError(409, "the order has no line; add one before placing it");
  // Every line's product exists: the line's productId is a restrict ref.
  const stocked = await ctx.db.select().from(products).where(inArray(products.id, [...wanted.keys()]));
  let total = 0;
  for (const p of stocked) {
    const quantity = wanted.get(p.id)!;
    if (p.stock < quantity) throw new HttpError(409, `not enough ${p.name}: ${p.stock} in stock, the order wants ${quantity}`);
    total += quantity * p.price;
  }
  for (const p of stocked) await ctx.db.update(products).set({ stock: p.stock - wanted.get(p.id)! }).where(eq(products.id, p.id));
  const [placed] = await ctx.db.update(orders).set({ status: "placed", total }).where(eq(orders.id, row.id)).returning();
  if (!placed) throw new HttpError(404, "Order not found");
  return placed;
}

/**
 * POST /orders/:id/cancel: a placed order gives each product back what it took, then it (or a draft order) becomes
 * cancelled. Cancelling a cancelled order is 409.
 */
export async function cancel(row: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  if (row.status === "cancelled") throw new HttpError(409, "the order is already cancelled");
  if (row.status === "placed") {
    for (const [productId, quantity] of await quantities(row.id, ctx)) {
      await ctx.db.update(products).set({ stock: sql`${products.stock} + ${quantity}` }).where(eq(products.id, productId));
    }
  }
  const [cancelled] = await ctx.db.update(orders).set({ status: "cancelled" }).where(eq(orders.id, row.id)).returning();
  if (!cancelled) throw new HttpError(404, "Order not found");
  return cancelled;
}
