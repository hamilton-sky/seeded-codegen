import { Router } from "express";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { orderLines, orders, products } from "../db/schema.ts";
import { orderCreateSchema, type Order } from "../shared/orders.ts";
import { conflict, notFound, parseBody, serialized } from "./http.ts";
import { lineColumns } from "./order-lines.ts";

const columns = {
  id: orders.id,
  customer: orders.customer,
  status: orders.status,
  total: orders.total,
};

export async function findOrder(db: Db, id: string): Promise<Order | undefined> {
  const [row] = await db.select(columns).from(orders).where(eq(orders.id, id));
  return row;
}

/** Quantity taken per product, all of an order's lines added together. */
async function quantitiesByProduct(db: Pick<Db, "select">, orderId: string) {
  const lines = await db
    .select({ productId: orderLines.productId, quantity: orderLines.quantity })
    .from(orderLines)
    .where(eq(orderLines.orderId, orderId));
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.productId, (totals.get(line.productId) ?? 0) + line.quantity);
  return totals;
}

export function ordersRouter(db: Db) {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(orders).orderBy(asc(orders.seq)));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(orderCreateSchema, req.body);
    const [row] = await db
      .insert(orders)
      .values({ id: randomUUID(), customer: input.customer, status: "draft", total: 0 })
      .returning(columns);
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    const row = await findOrder(db, req.params.id);
    if (!row) throw notFound("Order");
    res.json(row);
  });

  router.get("/:id/order-lines", async (req, res) => {
    const order = await findOrder(db, req.params.id);
    if (!order) throw notFound("Order");
    res.json(
      await db
        .select(lineColumns)
        .from(orderLines)
        .where(eq(orderLines.orderId, order.id))
        .orderBy(asc(orderLines.seq)),
    );
  });

  router.post("/:id/place", async (req, res) => {
    const row = await serialized(() =>
      db.transaction(async (tx) => {
        const [order] = await tx.select(columns).from(orders).where(eq(orders.id, req.params.id));
        if (!order) throw notFound("Order");
        if (order.status !== "draft") throw conflict(`Order is ${order.status} and cannot be placed`);
        const wanted = await quantitiesByProduct(tx, order.id);
        if (wanted.size === 0) throw conflict("Order has no lines and cannot be placed");
        const stocked = await tx
          .select({ id: products.id, name: products.name, price: products.price, stock: products.stock })
          .from(products)
          .where(inArray(products.id, [...wanted.keys()]));
        let total = 0;
        for (const product of stocked) {
          const quantity = wanted.get(product.id) ?? 0;
          if (product.stock < quantity) {
            throw conflict(
              `Not enough stock of ${product.name}: ${product.stock} left, order needs ${quantity}`,
            );
          }
          total += quantity * product.price;
        }
        for (const product of stocked) {
          const quantity = wanted.get(product.id) ?? 0;
          await tx
            .update(products)
            .set({ stock: sql`${products.stock} - ${quantity}` })
            .where(eq(products.id, product.id));
        }
        const [placed] = await tx
          .update(orders)
          .set({ status: "placed", total })
          .where(eq(orders.id, order.id))
          .returning(columns);
        return placed;
      }),
    );
    res.json(row);
  });

  router.post("/:id/cancel", async (req, res) => {
    const row = await serialized(() =>
      db.transaction(async (tx) => {
        const [order] = await tx.select(columns).from(orders).where(eq(orders.id, req.params.id));
        if (!order) throw notFound("Order");
        if (order.status === "cancelled") throw conflict("Order is already cancelled");
        if (order.status === "placed") {
          const taken = await quantitiesByProduct(tx, order.id);
          for (const [productId, quantity] of taken) {
            await tx
              .update(products)
              .set({ stock: sql`${products.stock} + ${quantity}` })
              .where(eq(products.id, productId));
          }
        }
        const [cancelled] = await tx
          .update(orders)
          .set({ status: "cancelled" })
          .where(eq(orders.id, order.id))
          .returning(columns);
        return cancelled;
      }),
    );
    res.json(row);
  });

  return router;
}
