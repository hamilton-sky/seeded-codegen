// Hand-written rules for Order: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq, inArray } from "drizzle-orm";
import { orders } from "../db/order-schema.ts";
import type { Order } from "../db/order-schema.ts";
import { orderLines } from "../db/order-line-schema.ts";
import { products } from "../db/product-schema.ts";
import type { CreateOrder } from "../shared/order.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** POST /orders: status and total are never set by the client; every new order starts draft with a total of 0. */
export async function beforeCreate(input: CreateOrder, _ctx: HookContext): Promise<CreateOrder> {
  return { customer: input.customer, status: "draft", total: 0 };
}

/** The quantity this order takes of each product, all its lines added together. */
async function quantitiesByProduct(orderId: string, ctx: HookContext): Promise<Map<string, number>> {
  const lines = await ctx.db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
  const byProduct = new Map<string, number>();
  for (const line of lines) {
    byProduct.set(line.productId, (byProduct.get(line.productId) ?? 0) + line.quantity);
  }
  return byProduct;
}

async function setOrder(id: string, values: Partial<Pick<Order, "status" | "total">>, ctx: HookContext): Promise<Order> {
  const [updated] = await ctx.db.update(orders).set(values).where(eq(orders.id, id)).returning();
  if (!updated) throw new HttpError(404, `order ${id} not found`);
  return updated;
}

/**
 * POST /orders/:id/place: only a draft order with at least one line; every product must have enough stock for all
 * of the order's lines (409 otherwise, nothing changes). Takes the stock, sets the total from current prices and
 * marks the order placed.
 */
export async function place(row: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  if (row.status !== "draft") {
    throw new HttpError(409, `order is ${row.status}: only a draft order can be placed`);
  }
  const byProduct = await quantitiesByProduct(row.id, ctx);
  if (byProduct.size === 0) throw new HttpError(409, "order has no lines: it cannot be placed");

  const rows = await ctx.db.select().from(products).where(inArray(products.id, [...byProduct.keys()]));
  const productById = new Map(rows.map((p) => [p.id, p]));
  let total = 0;
  for (const [productId, quantity] of byProduct) {
    const product = productById.get(productId);
    if (!product) throw new HttpError(409, `product ${productId} no longer exists`);
    if (product.stock < quantity) {
      throw new HttpError(409, `not enough stock of ${product.name}: ${product.stock} left, ${quantity} needed`);
    }
    total += quantity * product.price;
  }
  for (const [productId, quantity] of byProduct) {
    const product = productById.get(productId)!;
    await ctx.db.update(products).set({ stock: product.stock - quantity }).where(eq(products.id, productId));
  }
  return setOrder(row.id, { status: "placed", total }, ctx);
}

/**
 * POST /orders/:id/cancel: a placed order gives its products back to stock; a draft order just becomes cancelled;
 * an order already cancelled is 409.
 */
export async function cancel(row: Order, _body: unknown, ctx: HookContext): Promise<Order> {
  if (row.status === "cancelled") throw new HttpError(409, "order is already cancelled");
  if (row.status === "placed") {
    const byProduct = await quantitiesByProduct(row.id, ctx);
    if (byProduct.size > 0) {
      const rows = await ctx.db.select().from(products).where(inArray(products.id, [...byProduct.keys()]));
      for (const product of rows) {
        const quantity = byProduct.get(product.id) ?? 0;
        await ctx.db.update(products).set({ stock: product.stock + quantity }).where(eq(products.id, product.id));
      }
    }
  }
  return setOrder(row.id, { status: "cancelled" }, ctx);
}
