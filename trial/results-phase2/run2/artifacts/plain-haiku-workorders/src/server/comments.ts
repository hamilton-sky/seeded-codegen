import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { comments } from "../db/comments.ts";
import { workOrders } from "../db/work-orders.ts";
import { commentInput } from "../shared/comments.ts";
import { CLOSED_STATUSES } from "../shared/constants.ts";
import { HttpError, callerOf, parseBody, requireUser } from "./http.ts";

export function commentsRouter(db: Db): Router {
  const router = Router();

  async function load(id: string) {
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    if (!row) throw new HttpError(404, "Comment not found");
    return row;
  }

  router.get("/", async (req, res) => {
    const workOrderId = typeof req.query.workOrderId === "string" ? req.query.workOrderId : undefined;
    if (workOrderId) {
      res.json(
        await db.select().from(comments).where(eq(comments.workOrderId, workOrderId)).orderBy(asc(comments.createdAt)),
      );
      return;
    }
    res.json(await db.select().from(comments).orderBy(asc(comments.createdAt)));
  });

  // Anyone signed in may comment while the work order is open.
  router.post("/", async (req, res) => {
    const author = requireUser(req);
    const input = parseBody(commentInput, req.body);
    const [wo] = await db
      .select({ status: workOrders.status })
      .from(workOrders)
      .where(eq(workOrders.id, input.workOrderId));
    if (!wo) throw new HttpError(400, "Unknown work order");
    if (CLOSED_STATUSES.includes(wo.status)) {
      throw new HttpError(409, "This work order is closed, so it takes no more comments");
    }
    const [row] = await db
      .insert(comments)
      .values({
        id: randomUUID(),
        workOrderId: input.workOrderId,
        body: input.body,
        authorId: author,
        createdAt: new Date().toISOString(),
      })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(req.params.id));
  });

  // Only the author or a supervisor takes a comment back.
  router.delete("/:id", async (req, res) => {
    const caller = requireUser(req);
    const row = await load(req.params.id);
    if (callerOf(req).role !== "supervisor" && row.authorId !== caller) {
      throw new HttpError(403, "Only the author or a supervisor may remove this comment");
    }
    await db.delete(comments).where(eq(comments.id, row.id));
    res.status(204).end();
  });

  return router;
}
