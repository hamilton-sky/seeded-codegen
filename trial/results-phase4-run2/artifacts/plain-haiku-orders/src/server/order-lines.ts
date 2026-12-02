import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq } from "drizzle-orm";
import { type Db } from "../db/client.ts";
import { orderLines, orders, products, type OrderLine } from "../db/schema.ts";
import { orderLineCreateSchema } from "../shared/order-line.ts";
import { badRequest, conflict, notFound, parseBody } from "./http.ts";

async function findOrderLine(db: Db, id: string): Promise<OrderLine> {
  const [row] = await db.select().from(orderLines).where(eq(orderLines.id, id));
  if (!row) throw notFound("order line");
  return row;
}

export function orderLinesRouter(db: Db): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const input = parseBody(orderLineCreateSchema, req.body);

    const [order] = await db.select().from(orders).where(eq(orders.id, input.orderId));
    if (!order) throw badRequest("the order does not exist");
    const [product] = await db.select().from(products).where(eq(products.id, input.productId));
    if (!product) throw badRequest("the product does not exist");
    if (order.status !== "draft") throw conflict("lines can only be added to a draft order");

    const [row] = await db
      .insert(orderLines)
      .values({ id: randomUUID(), orderId: input.orderId, productId: input.productId, quantity: input.quantity })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findOrderLine(db, req.params.id));
  });

  router.delete("/:id", async (req, res) => {
    const line = await findOrderLine(db, req.params.id);
    const [order] = await db.select().from(orders).where(eq(orders.id, line.orderId));
    if (order?.status !== "draft") throw conflict("lines can only be deleted from a draft order");
    await db.delete(orderLines).where(eq(orderLines.id, line.id));
    res.status(204).end();
  });

  return router;
}
