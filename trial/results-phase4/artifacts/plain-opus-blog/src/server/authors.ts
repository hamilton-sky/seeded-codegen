import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { authors, posts } from "../db/schema.ts";
import { authorCreateSchema } from "../shared/authors.ts";
import { HttpError, notFound, parseBody } from "./errors.ts";

export function authorsRouter(db: Db): Router {
  const router = Router();

  async function find(id: string) {
    const [row] = await db.select().from(authors).where(eq(authors.id, id));
    if (!row) throw notFound("Author");
    return row;
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(authors).orderBy(asc(authors.name), asc(authors.id)));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(authorCreateSchema, req.body);
    const [row] = await db
      .insert(authors)
      .values({ id: randomUUID(), name: input.name })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.get("/:id/posts", async (req, res) => {
    const author = await find(req.params.id);
    res.json(
      await db.select().from(posts).where(eq(posts.authorId, author.id)).orderBy(asc(posts.title), asc(posts.id)),
    );
  });

  router.delete("/:id", async (req, res) => {
    const author = await find(req.params.id);
    const [child] = await db.select({ id: posts.id }).from(posts).where(eq(posts.authorId, author.id)).limit(1);
    if (child) throw new HttpError(409, "Author still has posts and cannot be deleted");
    await db.delete(authors).where(eq(authors.id, author.id));
    res.status(204).end();
  });

  return router;
}
