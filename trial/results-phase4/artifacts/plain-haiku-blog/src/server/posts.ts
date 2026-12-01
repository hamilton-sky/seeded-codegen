import { Router } from "express";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { posts } from "../db/schema.ts";
import { postInput, postPatch } from "../shared/posts.ts";
import { authorExists } from "./authors.ts";
import { badRequest, parsePublished, sendError } from "./http.ts";

async function findPost(db: Db, id: string) {
  const [row] = await db.select().from(posts).where(eq(posts.id, id)).limit(1);
  return row;
}

export function postsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req: Request, res: Response) => {
    const published = parsePublished(req.query.published);
    if (published === "invalid") return badRequest(res, "published must be true or false");
    const rows = await db
      .select()
      .from(posts)
      .where(published === undefined ? undefined : eq(posts.published, published));
    res.json(rows);
  });

  router.post("/", async (req: Request, res: Response) => {
    const parsed = postInput.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const input = parsed.data;
    if (!(await authorExists(db, input.authorId))) {
      return badRequest(res, "author does not exist");
    }
    const [row] = await db
      .insert(posts)
      .values({ id: randomUUID(), ...input })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req: Request, res: Response) => {
    const row = await findPost(db, req.params.id);
    if (!row) return sendError(res, 404, "Post not found");
    res.json(row);
  });

  router.patch("/:id", async (req: Request, res: Response) => {
    const id = req.params.id;
    const current = await findPost(db, id);
    if (!current) return sendError(res, 404, "Post not found");
    const parsed = postPatch.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const patch = parsed.data;
    if (patch.authorId !== undefined && !(await authorExists(db, patch.authorId))) {
      return badRequest(res, "author does not exist");
    }
    if (Object.keys(patch).length === 0) {
      res.json(current);
      return;
    }
    const [row] = await db.update(posts).set(patch).where(eq(posts.id, id)).returning();
    res.json(row);
  });

  router.delete("/:id", async (req: Request, res: Response) => {
    const id = req.params.id;
    const row = await findPost(db, id);
    if (!row) return sendError(res, 404, "Post not found");
    await db.delete(posts).where(eq(posts.id, id));
    res.json(row);
  });

  return router;
}
