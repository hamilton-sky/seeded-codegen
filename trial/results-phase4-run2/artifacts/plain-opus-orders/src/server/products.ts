import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { orderLines, products } from "../db/schema.ts";
import { productCreateSchema, productUpdateSchema, type Product } from "../shared/products.ts";
import { conflict, notFound, parseBody, serialized } from "./http.ts";

const columns = {
  id: products.id,
  name: products.name,
  price: products.price,
  stock: products.stock,
};

export async function findProduct(db: Db, id: string): Promise<Product | undefined> {
  const [row] = await db.select(columns).from(products).where(eq(products.id, id));
  return row;
}

export function productsRouter(db: Db) {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(products).orderBy(asc(products.seq)));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(productCreateSchema, req.body);
    const [row] = await db
      .insert(products)
      .values({ id: randomUUID(), name: input.name, price: input.price, stock: input.stock ?? 0 })
      .returning(columns);
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    const row = await findProduct(db, req.params.id);
    if (!row) throw notFound("Product");
    res.json(row);
  });

  router.patch("/:id", async (req, res) => {
    const input = parseBody(productUpdateSchema, req.body);
    const row = await serialized(async () => {
      const existing = await findProduct(db, req.params.id);
      if (!existing) throw notFound("Product");
      const changes: Partial<Omit<Product, "id">> = {};
      if (input.name !== undefined) changes.name = input.name;
      if (input.price !== undefined) changes.price = input.price;
      if (input.stock !== undefined) changes.stock = input.stock;
      if (Object.keys(changes).length === 0) return existing;
      const [updated] = await db
        .update(products)
        .set(changes)
        .where(eq(products.id, req.params.id))
        .returning(columns);
      return updated;
    });
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    await serialized(async () => {
      const existing = await findProduct(db, req.params.id);
      if (!existing) throw notFound("Product");
      const [used] = await db
        .select({ id: orderLines.id })
        .from(orderLines)
        .where(eq(orderLines.productId, req.params.id))
        .limit(1);
      if (used) throw conflict("Product is on an order line and cannot be deleted");
      await db.delete(products).where(eq(products.id, req.params.id));
    });
    res.status(204).end();
  });

  return router;
}
