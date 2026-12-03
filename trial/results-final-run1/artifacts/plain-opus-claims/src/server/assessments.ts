import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments } from "../db/schema.ts";
import { assessmentCreateSchema } from "../shared/assessments.ts";
import { badRequest, conflict, forbidden, notFound, parseBody, requireCaller, requireRole, routeId } from "./http.ts";
import { assessmentsOf, findClaim } from "./queries.ts";

export function assessmentsRouter(db: Db): Router {
  const r = Router();

  async function loadAssessment(id: string) {
    const [row] = await assessmentsOf(db, eq(assessments.id, id));
    if (!row) throw notFound("Assessment not found");
    return row;
  }

  r.get("/", async (req, res) => {
    const conds: SQL[] = [];
    if (typeof req.query.recommendation === "string") conds.push(eq(assessments.recommendation, req.query.recommendation));
    if (typeof req.query.claimId === "string") conds.push(eq(assessments.claimId, req.query.claimId));
    res.json(await assessmentsOf(db, conds.length ? and(...conds) : undefined));
  });

  r.post("/", async (req, res) => {
    const caller = requireCaller(req, "write an assessment");
    requireRole(caller, ["adjuster"], "write an assessment");
    const input = parseBody(assessmentCreateSchema, req.body);
    const claim = await findClaim(db, input.claimId);
    if (!claim) throw badRequest("Unknown claim");
    if (claim.status !== "in-review") {
      throw conflict(`Assessments are written only while a claim is under review; this one is ${claim.status}`);
    }
    const id = randomUUID();
    await db.insert(assessments).values({
      id,
      claimId: claim.id,
      recommendation: input.recommendation,
      amount: input.amount,
      note: input.note?.trim() ? input.note : null,
      adjusterId: caller.userId,
    });
    res.status(201).json(await loadAssessment(id));
  });

  r.get("/:id", async (req, res) => {
    res.json(await loadAssessment(routeId(req)));
  });

  r.delete("/:id", async (req, res) => {
    const caller = requireCaller(req, "take back an assessment");
    const row = await loadAssessment(routeId(req));
    if (caller.role !== "manager" && !(caller.role === "adjuster" && caller.userId === row.adjusterId)) {
      throw forbidden("Only the adjuster who wrote this assessment, or a manager, may take it back");
    }
    const claim = await findClaim(db, row.claimId);
    if (claim && claim.status !== "in-review") {
      throw conflict(`The claim is ${claim.status}: assessments can be taken back only while it is under review`);
    }
    await db.delete(assessments).where(eq(assessments.id, row.id));
    res.status(204).end();
  });

  return r;
}
