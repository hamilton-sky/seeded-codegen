import { randomUUID } from "node:crypto";
import express from "express";
import type { Router } from "express";
import { and, asc, eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments } from "../db/schema.ts";
import { RECOMMENDATIONS, assessmentCreateSchema } from "../shared/assessments.ts";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  parseBody,
  queryOneOf,
  queryValue,
  requireCaller,
} from "./http.ts";
import { assessmentView, findClaim } from "./views.ts";

export function assessmentsRouter(db: Db): Router {
  const router = express.Router();

  async function load(id: string) {
    const rows = await db.select().from(assessments).where(eq(assessments.id, id));
    const row = rows[0];
    if (!row) throw notFound(`No assessment with id ${id}`);
    return row;
  }

  router.get("/", async (req, res) => {
    const recommendation = queryOneOf(req.query.recommendation, RECOMMENDATIONS, "recommendation");
    const claimId = queryValue(req.query.claimId);
    const conditions: SQL[] = [];
    if (recommendation) conditions.push(eq(assessments.recommendation, recommendation));
    if (claimId) conditions.push(eq(assessments.claimId, claimId));
    const rows = await db
      .select()
      .from(assessments)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(assessments.createdAt), asc(assessments.id));
    res.json(rows.map(assessmentView));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    if (caller.role !== "adjuster") throw forbidden("Only adjusters write assessments");
    const input = parseBody(assessmentCreateSchema, req.body);
    const claim = await findClaim(db, input.claimId);
    if (!claim) throw badRequest(`claimId: no claim with id ${input.claimId}`);
    if (claim.status !== "in-review") {
      throw conflict(`Assessments are written only while a claim is under review; this one is ${claim.status}`);
    }
    const id = randomUUID();
    await db.insert(assessments).values({
      id,
      claimId: claim.id,
      recommendation: input.recommendation,
      amount: input.amount,
      note: input.note ? input.note : null,
      adjusterId: caller.userId,
    });
    res.status(201).json(assessmentView(await load(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(assessmentView(await load(req.params.id)));
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const row = await load(req.params.id);
    if (caller.role !== "manager" && !(caller.role === "adjuster" && caller.userId === row.adjusterId)) {
      throw forbidden("Only the adjuster who wrote this assessment, or a manager, may take it back");
    }
    const claim = await findClaim(db, row.claimId);
    if (claim && claim.status !== "in-review") {
      throw conflict(`The claim is ${claim.status}: assessments can only be taken back while it is under review`);
    }
    await db.delete(assessments).where(eq(assessments.id, row.id));
    res.status(204).end();
  });

  return router;
}
