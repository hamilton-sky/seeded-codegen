import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { authors, posts } from "../db/schema.ts";
import { postCreateSchema, postUpdateSchema, type Post } from "../shared/posts.ts";
import { HttpError, notFound, parseBody } from "./http.ts";

export function toPost(row: typeof posts.$inferSelect): Post {
  return {
    id: row.id,
    authorId: row.authorId,
    title: row.title,
    body: row.body,
    published: row.published,
  };
}

export function postsRouter(db: Db): Router {
  const router = Router();

  async function findPost(id: string) {
    const [row] = await db.select().from(posts).where(eq(posts.id, id));
    if (!row) throw notFound("Post");
    return row;
  }

  async function requireAuthor(id: string) {
    const [row] = await db.select({ id: authors.id }).from(authors).where(eq(authors.id, id));
    if (!row) throw new HttpError(400, `Author ${id} does not exist`);
  }

  router.get("/", async (req, res) => {
    const raw = req.query.published;
    let filter: boolean | undefined;
    if (raw !== undefined && raw !== "") {
      if (raw === "true") filter = true;
      else if (raw === "false") filter = false;
      else throw new HttpError(400, "published must be true or false");
    }
    const query = db.select().from(posts);
    const rows = await (filter === undefined ? query : query.where(eq(posts.published, filter))).orderBy(
      asc(posts.createdAt),
      asc(posts.id),
    );
    res.json(rows.map(toPost));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(postCreateSchema, req.body);
    await requireAuthor(input.authorId);
    const [row] = await db
      .insert(posts)
      .values({ id: randomUUID(), ...input })
      .returning();
    res.status(201).json(toPost(row!));
  });

  router.get("/:id", async (req, res) => {
    res.json(toPost(await findPost(req.params.id)));
  });

  // PATCH changes parts of a post; PUT is accepted with the same partial semantics.
  router.patch("/:id", update);
  router.put("/:id", update);

  async function update(req: Request<{ id: string }>, res: Response) {
    const existing = await findPost(req.params.id);
    const input = parseBody(postUpdateSchema, req.body);
    if (input.authorId !== undefined) await requireAuthor(input.authorId);
    const changes = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    if (Object.keys(changes).length === 0) {
      res.json(toPost(existing));
      return;
    }
    const [row] = await db.update(posts).set(changes).where(eq(posts.id, existing.id)).returning();
    res.json(toPost(row!));
  }

  router.delete("/:id", async (req, res) => {
    const existing = await findPost(req.params.id);
    await db.delete(posts).where(eq(posts.id, existing.id));
    res.status(204).end();
  });

  return router;
}
