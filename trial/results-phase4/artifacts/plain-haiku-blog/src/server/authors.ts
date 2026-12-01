import { Router } from "express";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { authors, posts } from "../db/schema.ts";
import { authorInput } from "../shared/authors.ts";
import { badRequest, parsePublished, sendError } from "./http.ts";

export async function findAuthor(db: Db, id: string) {
  const [row] = await db.select().from(authors).where(eq(authors.id, id)).limit(1);
  return row;
}

export async function authorExists(db: Db, id: string): Promise<boolean> {
  return (await findAuthor(db, id)) !== undefined;
}

export function authorsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req: Request, res: Response) => {
    const rows = await db.select().from(authors).orderBy(authors.name);
    res.json(rows);
  });

  router.post("/", async (req: Request, res: Response) => {
    const parsed = authorInput.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const [row] = await db
      .insert(authors)
      .values({ id: randomUUID(), name: parsed.data.name })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req: Request, res: Response) => {
    const row = await findAuthor(db, req.params.id);
    if (!row) return sendError(res, 404, "Author not found");
    res.json(row);
  });

  router.delete("/:id", async (req: Request, res: Response) => {
    const id = req.params.id;
    const row = await findAuthor(db, id);
    if (!row) return sendError(res, 404, "Author not found");
    const [child] = await db.select({ id: posts.id }).from(posts).where(eq(posts.authorId, id)).limit(1);
    if (child) return sendError(res, 409, "conflict: author still has posts");
    await db.delete(authors).where(eq(authors.id, id));
    res.json(row);
  });

  router.get("/:id/posts", async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!(await authorExists(db, id))) return sendError(res, 404, "Author not found");
    const published = parsePublished(req.query.published);
    if (published === "invalid") return badRequest(res, "published must be true or false");
    const rows = await db
      .select()
      .from(posts)
      .where(
        published === undefined
          ? eq(posts.authorId, id)
          : and(eq(posts.authorId, id), eq(posts.published, published)),
      );
    res.json(rows);
  });

  return router;
}
