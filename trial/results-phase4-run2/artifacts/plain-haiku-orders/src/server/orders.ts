import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq, inArray } from "drizzle-orm";
import { type Db } from "../db/client.ts";
import { orderLines, orders, products, type Order } from "../db/schema.ts";
import { orderCreateSchema } from "../shared/order.ts";
import { conflict, notFound, parseBody } from "./http.ts";

async function findOrder(db: Db, id: string): Promise<Order> {
  const [row] = await db.select().from(orders).where(eq(orders.id, id));
  if (!row) throw notFound("order");
  return row;
}

// Takes the order's products out of stock and sets its total. All or nothing: any refusal rolls back.
async function placeOrder(db: Db, id: string): Promise<Order> {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, id));
    if (!order) throw notFound("order");
    if (order.status !== "draft") throw conflict("only a draft order can be placed");

    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, id));
    if (lines.length === 0) throw conflict("the order has no lines");

    const productIds = [...new Set(lines.map((line) => line.productId))];
    const productRows = await tx.select().from(products).where(inArray(products.id, productIds));
    const byId = new Map(productRows.map((product) => [product.id, product] as const));

    let total = 0;
    const needed = new Map<string, number>();
    for (const line of lines) {
      const product = byId.get(line.productId);
      if (!product) throw conflict("a product on the order no longer exists");
      needed.set(line.productId, (needed.get(line.productId) ?? 0) + line.quantity);
      total += line.quantity * product.price;
    }

    for (const [productId, quantity] of needed) {
      const product = byId.get(productId);
      if (!product) throw conflict("a product on the order no longer exists");
      if (product.stock < quantity) throw conflict(`not enough stock of ${product.name}`);
      await tx.update(products).set({ stock: product.stock - quantity }).where(eq(products.id, productId));
    }

    const [placed] = await tx.update(orders).set({ status: "placed", total }).where(eq(orders.id, id)).returning();
    return placed;
  });
}

// Cancels the order; a placed order gives its products back to stock. All or nothing.
async function cancelOrder(db: Db, id: string): Promise<Order> {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, id));
    if (!order) throw notFound("order");
    if (order.status === "cancelled") throw conflict("the order is already cancelled");

    if (order.status === "placed") {
      const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, id));
      const back = new Map<string, number>();
      for (const line of lines) back.set(line.productId, (back.get(line.productId) ?? 0) + line.quantity);
      for (const [productId, quantity] of back) {
        const [product] = await tx.select().from(products).where(eq(products.id, productId));
        if (!product) throw notFound("product");
        await tx.update(products).set({ stock: product.stock + quantity }).where(eq(products.id, productId));
      }
    }

    const [cancelled] = await tx.update(orders).set({ status: "cancelled" }).where(eq(orders.id, id)).returning();
    return cancelled;
  });
}

export function ordersRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(orders));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(orderCreateSchema, req.body);
    const [row] = await db
      .insert(orders)
      .values({ id: randomUUID(), customer: input.customer, status: "draft", total: 0 })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findOrder(db, req.params.id));
  });

  router.get("/:id/order-lines", async (req, res) => {
    const id = req.params.id;
    await findOrder(db, id);
    res.json(await db.select().from(orderLines).where(eq(orderLines.orderId, id)));
  });

  router.post("/:id/place", async (req, res) => {
    res.json(await placeOrder(db, req.params.id));
  });

  router.post("/:id/cancel", async (req, res) => {
    res.json(await cancelOrder(db, req.params.id));
  });

  return router;
}
