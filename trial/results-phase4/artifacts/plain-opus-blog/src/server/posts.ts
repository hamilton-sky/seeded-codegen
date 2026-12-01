import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { authors, posts } from "../db/schema.ts";
import { postCreateSchema, postUpdateSchema } from "../shared/posts.ts";
import { HttpError, notFound, parseBody } from "./errors.ts";

function parseBool(value: unknown, name: string): boolean | undefined {
  if (value === undefined || value === "") return undefined;
  if (value === "true" || value === "1" || value === "yes") return true;
  if (value === "false" || value === "0" || value === "no") return false;
  throw new HttpError(400, `${name} must be true or false`);
}

export function postsRouter(db: Db): Router {
  const router = Router();

  async function find(id: string) {
    const [row] = await db.select().from(posts).where(eq(posts.id, id));
    if (!row) throw notFound("Post");
    return row;
  }

  async function requireAuthor(authorId: string) {
    const [row] = await db.select({ id: authors.id }).from(authors).where(eq(authors.id, authorId));
    if (!row) throw new HttpError(400, "authorId: Author does not exist");
  }

  router.get("/", async (req, res) => {
    const conditions: SQL[] = [];
    const published = parseBool(req.query.published, "published");
    if (published !== undefined) conditions.push(eq(posts.published, published));
    if (typeof req.query.authorId === "string" && req.query.authorId !== "") {
      conditions.push(eq(posts.authorId, req.query.authorId));
    }
    res.json(
      await db
        .select()
        .from(posts)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(asc(posts.title), asc(posts.id)),
    );
  });

  router.post("/", async (req, res) => {
    const input = parseBody(postCreateSchema, req.body);
    await requireAuthor(input.authorId);
    const [row] = await db
      .insert(posts)
      .values({
        id: randomUUID(),
        authorId: input.authorId,
        title: input.title,
        body: input.body,
        published: input.published ?? false,
      })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.patch("/:id", update);
  router.put("/:id", update);

  async function update(req: Request<{ id: string }>, res: Response) {
    const existing = await find(req.params.id);
    const input = parseBody(postUpdateSchema, req.body);
    if (input.authorId !== undefined) await requireAuthor(input.authorId);
    if (Object.keys(input).length === 0) {
      res.json(existing);
      return;
    }
    const [row] = await db.update(posts).set(input).where(eq(posts.id, existing.id)).returning();
    res.json(row);
  }

  router.delete("/:id", async (req, res) => {
    const existing = await find(req.params.id);
    await db.delete(posts).where(eq(posts.id, existing.id));
    res.status(204).end();
  });

  return router;
}
