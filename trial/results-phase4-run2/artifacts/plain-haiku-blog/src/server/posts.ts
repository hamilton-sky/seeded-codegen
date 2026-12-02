import { Router } from "express";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { authors, posts } from "../db/schema.ts";
import { postCreate, postPatch } from "../shared/posts.ts";
import { badRequest, notFound, zodDetail } from "./http.ts";

async function findPost(db: Db, id: string) {
  const [row] = await db.select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!row) throw notFound();
  return row;
}

async function requireAuthor(db: Db, authorId: string): Promise<void> {
  const [row] = await db
    .select({ id: authors.id })
    .from(authors)
    .where(eq(authors.id, authorId))
    .limit(1);
  if (!row) throw badRequest("author does not exist");
}

export function postsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const published = req.query.published;
    if (published === undefined) {
      res.json(await db.select().from(posts));
      return;
    }
    if (published !== "true" && published !== "false") {
      throw badRequest("published must be true or false");
    }
    res.json(await db.select().from(posts).where(eq(posts.published, published === "true")));
  });

  router.post("/", async (req, res) => {
    const parsed = postCreate.safeParse(req.body);
    if (!parsed.success) throw badRequest(zodDetail(parsed.error));
    await requireAuthor(db, parsed.data.authorId);
    const row = { id: randomUUID(), ...parsed.data };
    await db.insert(posts).values(row);
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findPost(db, req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const existing = await findPost(db, req.params.id);
    const parsed = postPatch.safeParse(req.body);
    if (!parsed.success) throw badRequest(zodDetail(parsed.error));

    const changes: Partial<typeof posts.$inferInsert> = {};
    if (parsed.data.authorId !== undefined) {
      await requireAuthor(db, parsed.data.authorId);
      changes.authorId = parsed.data.authorId;
    }
    if (parsed.data.title !== undefined) changes.title = parsed.data.title;
    if (parsed.data.body !== undefined) changes.body = parsed.data.body;
    if (parsed.data.published !== undefined) changes.published = parsed.data.published;

    if (Object.keys(changes).length === 0) {
      res.json(existing);
      return;
    }
    const [row] = await db.update(posts).set(changes).where(eq(posts.id, existing.id)).returning();
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    const existing = await findPost(db, req.params.id);
    await db.delete(posts).where(eq(posts.id, existing.id));
    res.status(204).end();
  });

  return router;
}
