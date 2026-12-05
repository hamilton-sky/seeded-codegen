import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments, workOrders } from "../db/schema.ts";
import { commentCreateSchema } from "../shared/comments.ts";
import { badRequest, conflict, forbidden, notFound, parseBody, requireUser } from "./http.ts";
import { toComment } from "./workOrders.ts";

export function commentsRouter(db: Db): Router {
  const r = Router();

  async function find(id: string) {
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    if (!row) throw notFound(`Comment ${id} not found`);
    return row;
  }

  r.get("/", async (req, res) => {
    const wo = typeof req.query.workOrderId === "string" ? req.query.workOrderId : undefined;
    const rows = await db
      .select()
      .from(comments)
      .where(wo ? eq(comments.workOrderId, wo) : undefined)
      .orderBy(asc(comments.createdAt), asc(comments.id));
    res.json(rows.map(toComment));
  });

  r.post("/", async (req, res) => {
    const user = requireUser(req);
    const body = parseBody(commentCreateSchema, req.body);
    const [wo] = await db
      .select({ id: workOrders.id, status: workOrders.status })
      .from(workOrders)
      .where(eq(workOrders.id, body.workOrderId));
    if (!wo) throw badRequest(`Unknown work order: ${body.workOrderId}`);
    if (wo.status === "done" || wo.status === "cancelled") {
      throw conflict(`This work order is ${wo.status}: it takes no more comments`);
    }
    const id = randomUUID();
    await db.insert(comments).values({ id, workOrderId: wo.id, body: body.body, authorId: user.userId, createdAt: new Date() });
    res.status(201).json(toComment(await find(id)));
  });

  r.get("/:id", async (req, res) => {
    res.json(toComment(await find(req.params.id)));
  });

  r.delete("/:id", async (req, res) => {
    const user = requireUser(req);
    const c = await find(req.params.id);
    if (c.authorId !== user.userId && user.role !== "supervisor") {
      throw forbidden("Only whoever wrote a comment or a supervisor may take it back");
    }
    await db.delete(comments).where(eq(comments.id, c.id));
    res.status(204).end();
  });

  return r;
}
