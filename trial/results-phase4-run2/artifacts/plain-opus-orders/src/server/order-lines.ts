import { Router } from "express";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { orderLines, orders, products } from "../db/schema.ts";
import { orderLineCreateSchema, type OrderLine } from "../shared/order-lines.ts";
import { badRequest, conflict, notFound, parseBody, serialized } from "./http.ts";

export const lineColumns = {
  id: orderLines.id,
  orderId: orderLines.orderId,
  productId: orderLines.productId,
  quantity: orderLines.quantity,
};

async function findLine(db: Db, id: string): Promise<OrderLine | undefined> {
  const [row] = await db.select(lineColumns).from(orderLines).where(eq(orderLines.id, id));
  return row;
}

async function orderStatus(db: Db, id: string) {
  const [row] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, id));
  return row?.status;
}

export function orderLinesRouter(db: Db) {
  const router = Router();

  router.post("/", async (req, res) => {
    const input = parseBody(orderLineCreateSchema, req.body);
    const row = await serialized(async () => {
      const status = await orderStatus(db, input.orderId);
      if (!status) throw badRequest("Order does not exist");
      const [product] = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.id, input.productId));
      if (!product) throw badRequest("Product does not exist");
      if (status !== "draft") throw conflict(`Order is ${status}; lines can only be added to a draft order`);
      const [inserted] = await db
        .insert(orderLines)
        .values({ id: randomUUID(), ...input })
        .returning(lineColumns);
      return inserted;
    });
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    const row = await findLine(db, req.params.id);
    if (!row) throw notFound("Order line");
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    await serialized(async () => {
      const line = await findLine(db, req.params.id);
      if (!line) throw notFound("Order line");
      const status = await orderStatus(db, line.orderId);
      if (status !== "draft") throw conflict(`Order is ${status}; lines can only be removed from a draft order`);
      await db.delete(orderLines).where(eq(orderLines.id, line.id));
    });
    res.status(204).end();
  });

  return router;
}
