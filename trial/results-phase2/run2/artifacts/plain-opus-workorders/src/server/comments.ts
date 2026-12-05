import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments, workOrders } from "../db/schema.ts";
import { commentCreateSchema, type Comment } from "../shared/comments.ts";
import { OPEN_STATUSES, type Status } from "../shared/workOrders.ts";
import { badRequest, conflict, forbidden, notFound, parseBody, requireCaller } from "./http.ts";

function serialize(c: typeof comments.$inferSelect): Comment {
  return {
    id: c.id,
    workOrderId: c.workOrderId,
    body: c.body,
    authorId: c.authorId,
    createdAt: c.createdAt.toISOString(),
  };
}

export function commentsRouter(db: Db) {
  const r = Router();

  async function find(id: string) {
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    if (!row) throw notFound(`Comment ${id} not found`);
    return row;
  }

  r.get("/", async (req, res) => {
    const woId = req.query.workOrderId;
    const q = db.select().from(comments);
    const rows = await (typeof woId === "string" && woId
      ? q.where(eq(comments.workOrderId, woId))
      : q
    ).orderBy(asc(comments.createdAt), asc(comments.id));
    res.json(rows.map(serialize));
  });

  r.get("/:id", async (req, res) => {
    res.json(serialize(await find(req.params.id)));
  });

  r.post("/", async (req, res) => {
    const me = requireCaller(req);
    const body = parseBody(commentCreateSchema, req.body);
    const [wo] = await db
      .select({ id: workOrders.id, status: workOrders.status })
      .from(workOrders)
      .where(eq(workOrders.id, body.workOrderId));
    if (!wo) throw badRequest(`Unknown work order ${body.workOrderId}`);
    if (!OPEN_STATUSES.includes(wo.status as Status)) {
      throw conflict(`This work order is ${wo.status}; it takes no more comments`);
    }
    const id = randomUUID();
    await db.insert(comments).values({ id, workOrderId: wo.id, body: body.body, authorId: me.id, createdAt: new Date() });
    res.status(201).json(serialize(await find(id)));
  });

  r.delete("/:id", async (req, res) => {
    const me = requireCaller(req);
    const c = await find(req.params.id);
    if (c.authorId !== me.id && me.role !== "supervisor") {
      throw forbidden("Only whoever wrote this comment or a supervisor can take it back");
    }
    await db.delete(comments).where(eq(comments.id, c.id));
    res.status(204).end();
  });

  return r;
}
