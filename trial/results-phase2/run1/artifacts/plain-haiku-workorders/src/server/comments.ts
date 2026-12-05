import { randomUUID } from "node:crypto";
import express from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments, workOrders } from "../db/schema.ts";
import { commentInput } from "../shared/comments.ts";
import { HttpError, exclusive, iso, parse, requireCaller } from "./http.ts";

export function commentView(row: typeof comments.$inferSelect) {
  return {
    id: row.id,
    workOrderId: row.workOrderId,
    body: row.body,
    authorId: row.authorId,
    createdAt: iso(row.createdAt),
  };
}

export function commentsRouter(db: Db) {
  const router = express.Router();

  async function loadOne(id: string) {
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    if (!row) throw new HttpError(404, "Unknown comment");
    return row;
  }

  router.get("/", async (req, res) => {
    const workOrderId = typeof req.query.workOrderId === "string" ? req.query.workOrderId : undefined;
    const rows = await db
      .select()
      .from(comments)
      .where(workOrderId ? eq(comments.workOrderId, workOrderId) : undefined)
      .orderBy(asc(comments.createdAt));
    res.json(rows.map(commentView));
  });

  router.post("/", async (req, res) => {
    const c = requireCaller(req);
    const input = parse(commentInput, req.body);
    const id = await exclusive(async () => {
      const [wo] = await db
        .select({ status: workOrders.status })
        .from(workOrders)
        .where(eq(workOrders.id, input.workOrderId));
      if (!wo) throw new HttpError(400, "Unknown work order");
      if (wo.status === "done" || wo.status === "cancelled") {
        throw new HttpError(409, "This work order is closed, so it takes no comments");
      }
      const [created] = await db
        .insert(comments)
        .values({ id: randomUUID(), workOrderId: input.workOrderId, body: input.body, authorId: c.id, createdAt: new Date() })
        .returning({ id: comments.id });
      return created!.id;
    });
    res.status(201).json(commentView(await loadOne(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(commentView(await loadOne(req.params.id)));
  });

  router.delete("/:id", async (req, res) => {
    const c = requireCaller(req);
    const id = req.params.id;
    await exclusive(async () => {
      const row = await loadOne(id);
      if (c.id !== row.authorId && c.role !== "supervisor") {
        throw new HttpError(403, "Only the author or a supervisor may remove this comment");
      }
      await db.delete(comments).where(eq(comments.id, id));
    });
    res.status(204).end();
  });

  return router;
}
