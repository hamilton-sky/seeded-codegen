import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments } from "../db/schema.ts";
import { recommendations, toCents } from "../shared/common.ts";
import { assessmentInput } from "../shared/assessment.ts";
import { HttpError } from "./errors.ts";
import { badRequest, parseBody, queryValue } from "./http.ts";
import { requireCaller, requireRole } from "./identity.ts";
import { claimExists, findAssessment, findClaim } from "./lookups.ts";
import { assessmentView, claimTotals, noTotals } from "./views.ts";

export function assessmentsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const recommendation = queryValue(req.query.recommendation, "recommendation");
    const claimId = queryValue(req.query.claimId, "claimId");
    if (
      recommendation !== undefined &&
      !(recommendations as readonly string[]).includes(recommendation)
    ) {
      throw badRequest("recommendation must be pay, decline or partial");
    }
    const rows = await db
      .select()
      .from(assessments)
      .where(
        and(
          recommendation === undefined ? undefined : eq(assessments.recommendation, recommendation),
          claimId === undefined ? undefined : eq(assessments.claimId, claimId),
        ),
      )
      .orderBy(assessments.id);
    res.json(rows.map(assessmentView));
  });

  router.post("/", async (req, res) => {
    const who = requireCaller(req);
    requireRole(who, ["adjuster"], "write an assessment");
    const input = parseBody(assessmentInput, req.body);
    if (!(await claimExists(db, input.claimId))) throw badRequest("unknown claim");
    const claim = await findClaim(db, input.claimId);
    if (claim.status !== "in-review") {
      throw new HttpError(409, "assessments are written only while a claim is under review");
    }
    const totals = (await claimTotals(db, [claim.id])).get(claim.id) ?? noTotals;
    const amountCents = toCents(input.amount);
    if (amountCents > totals.claimedCents) {
      throw new HttpError(409, "the amount is more than the claimed total");
    }
    const [row] = await db
      .insert(assessments)
      .values({
        id: randomUUID(),
        claimId: claim.id,
        recommendation: input.recommendation,
        amountCents,
        note: input.note || null,
        adjusterId: who.userId,
      })
      .returning();
    res.status(201).json(assessmentView(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(assessmentView(await findAssessment(db, req.params.id)));
  });

  router.delete("/:id", async (req, res) => {
    const who = requireCaller(req);
    const assessment = await findAssessment(db, req.params.id);
    const mayTake =
      who.role === "manager" || (who.role === "adjuster" && assessment.adjusterId === who.userId);
    if (!mayTake) throw new HttpError(403, "only the adjuster who wrote it or a manager may take it back");
    const claim = await findClaim(db, assessment.claimId);
    if (claim.status !== "in-review") {
      throw new HttpError(409, "an assessment can be taken back only while the claim is under review");
    }
    await db.delete(assessments).where(eq(assessments.id, assessment.id));
    res.status(204).end();
  });

  return router;
}
