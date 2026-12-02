import { Router } from "express";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { authors, posts } from "../db/schema.ts";
import { authorInput } from "../shared/authors.ts";
import { badRequest, conflict, isForeignKeyViolation, notFound, zodDetail } from "./http.ts";

async function findAuthor(db: Db, id: string) {
  const [row] = await db.select().from(authors).where(eq(authors.id, id)).limit(1);
  if (!row) throw notFound();
  return row;
}

export function authorsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(authors));
  });

  router.post("/", async (req, res) => {
    const parsed = authorInput.safeParse(req.body);
    if (!parsed.success) throw badRequest(zodDetail(parsed.error));
    const row = { id: randomUUID(), name: parsed.data.name };
    await db.insert(authors).values(row);
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findAuthor(db, req.params.id));
  });

  router.get("/:id/posts", async (req, res) => {
    const author = await findAuthor(db, req.params.id);
    res.json(await db.select().from(posts).where(eq(posts.authorId, author.id)));
  });

  router.delete("/:id", async (req, res) => {
    const author = await findAuthor(db, req.params.id);
    const [child] = await db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.authorId, author.id))
      .limit(1);
    if (child) throw conflict("author still has posts");
    try {
      await db.delete(authors).where(eq(authors.id, author.id));
    } catch (err) {
      if (isForeignKeyViolation(err)) throw conflict("author still has posts");
      throw err;
    }
    res.status(204).end();
  });

  return router;
}
