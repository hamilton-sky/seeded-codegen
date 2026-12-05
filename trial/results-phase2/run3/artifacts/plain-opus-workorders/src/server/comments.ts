import { randomUUID } from "node:crypto";
import express from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments } from "../db/comments.ts";
import { workOrders } from "../db/workOrders.ts";
import { commentCreateSchema, type Comment } from "../shared/comments.ts";
import { isClosed } from "../shared/workOrders.ts";
import { HttpError, isSupervisor, parseBody, requireCaller } from "./http.ts";

function toComment(c: typeof comments.$inferSelect): Comment {
  return {
    id: c.id,
    workOrderId: c.workOrderId,
    body: c.body,
    authorId: c.authorId,
    createdAt: c.createdAt.toISOString(),
  };
}

export function commentsRouter(db: Db) {
  const router = express.Router();

  async function load(id: string) {
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    if (!row) throw new HttpError(404, `Comment ${id} not found`);
    return row;
  }

  router.get("/", async (req, res) => {
    const woId = typeof req.query.workOrderId === "string" ? req.query.workOrderId : undefined;
    const rows = await db
      .select()
      .from(comments)
      .where(woId ? eq(comments.workOrderId, woId) : undefined)
      .orderBy(asc(comments.createdAt));
    res.json(rows.map(toComment));
  });

  router.get("/:id", async (req, res) => {
    res.json(toComment(await load(req.params.id)));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const body = parseBody(commentCreateSchema, req.body);
    const [wo] = await db
      .select({ id: workOrders.id, status: workOrders.status })
      .from(workOrders)
      .where(eq(workOrders.id, body.workOrderId));
    if (!wo) throw new HttpError(400, `Unknown work order ${body.workOrderId}`);
    if (isClosed(wo.status)) {
      throw new HttpError(409, `This work order is ${wo.status}; comments are closed`);
    }
    const id = randomUUID();
    await db.insert(comments).values({
      id,
      workOrderId: wo.id,
      body: body.body,
      authorId: caller.id,
      createdAt: new Date(),
    });
    res.status(201).json(toComment(await load(id)));
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const row = await load(req.params.id);
    if (row.authorId !== caller.id && !isSupervisor(caller)) {
      throw new HttpError(403, "Only whoever wrote a comment or a supervisor may take it back");
    }
    await db.delete(comments).where(eq(comments.id, row.id));
    res.status(204).end();
  });

  return router;
}
