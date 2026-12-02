import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq } from "drizzle-orm";
import { type Db } from "../db/client.ts";
import { orderLines, products, type Product } from "../db/schema.ts";
import { productCreateSchema, productPatchSchema } from "../shared/product.ts";
import { conflict, notFound, parseBody } from "./http.ts";

async function findProduct(db: Db, id: string): Promise<Product> {
  const [row] = await db.select().from(products).where(eq(products.id, id));
  if (!row) throw notFound("product");
  return row;
}

export function productsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(products));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(productCreateSchema, req.body);
    const [row] = await db
      .insert(products)
      .values({ id: randomUUID(), name: input.name, price: input.price, stock: input.stock })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findProduct(db, req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    await findProduct(db, id);
    const patch = parseBody(productPatchSchema, req.body);
    const changes: Partial<typeof products.$inferInsert> = {};
    if (patch.name !== undefined) changes.name = patch.name;
    if (patch.price !== undefined) changes.price = patch.price;
    if (patch.stock !== undefined) changes.stock = patch.stock;
    if (Object.keys(changes).length === 0) {
      res.json(await findProduct(db, id));
      return;
    }
    const [row] = await db.update(products).set(changes).where(eq(products.id, id)).returning();
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await findProduct(db, id);
    const used = await db
      .select({ id: orderLines.id })
      .from(orderLines)
      .where(eq(orderLines.productId, id))
      .limit(1);
    if (used.length > 0) throw conflict("the product is on an order");
    await db.delete(products).where(eq(products.id, id));
    res.status(204).end();
  });

  return router;
}
