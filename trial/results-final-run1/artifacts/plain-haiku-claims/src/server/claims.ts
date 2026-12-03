import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments, claimItems, claims } from "../db/schema.ts";
import {
  causes,
  claimStatuses,
  fromCents,
  type ClaimStatus,
  type Role,
} from "../shared/common.ts";
import { claimInput, claimPatch } from "../shared/claim.ts";
import { HttpError } from "./errors.ts";
import { badRequest, intParam, parseBody, queryValue } from "./http.ts";
import { requireCaller, requireRole } from "./identity.ts";
import { findClaim, policyExists } from "./lookups.ts";
import { notifyPayments } from "./payments.ts";
import { assessmentView, claimTotals, claimView, claimViews, itemView, noTotals } from "./views.ts";

const DECIDERS: Role[] = ["adjuster", "manager"];

type Move = {
  from: ClaimStatus[];
  to: ClaimStatus;
  owner?: boolean;
  roles?: Role[];
  needsItems?: boolean;
  needsAssessment?: boolean;
  notify?: "approved" | "paid";
};

/** The moves a claim can make, POST /claims/<id>/<move>. */
export const MOVES: Record<string, Move | undefined> = {
  submit: { owner: true, from: ["draft"], to: "submitted", needsItems: true },
  withdraw: { owner: true, from: ["draft", "submitted"], to: "withdrawn" },
  review: { roles: DECIDERS, from: ["submitted"], to: "in-review" },
  approve: { roles: DECIDERS, from: ["in-review"], to: "approved", needsAssessment: true, notify: "approved" },
  deny: { roles: DECIDERS, from: ["in-review"], to: "denied", needsAssessment: true },
  appeal: { owner: true, from: ["denied"], to: "in-review" },
  pay: { roles: ["finance"], from: ["approved"], to: "paid", notify: "paid" },
  lapse: { roles: ["manager"], from: ["draft"], to: "lapsed" },
};

export function claimsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const status = queryValue(req.query.status, "status");
    const cause = queryValue(req.query.cause, "cause");
    const policyId = queryValue(req.query.policyId, "policyId");
    if (status !== undefined && !(claimStatuses as readonly string[]).includes(status)) {
      throw badRequest("status is not a claim status");
    }
    if (cause !== undefined && !(causes as readonly string[]).includes(cause)) {
      throw badRequest("cause must be accident, theft, weather or other");
    }
    const limit = intParam(queryValue(req.query.limit, "limit"), "limit", 10, 1, 100);
    const offset = intParam(queryValue(req.query.offset, "offset"), "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    const where = and(
      status === undefined ? undefined : eq(claims.status, status),
      cause === undefined ? undefined : eq(claims.cause, cause),
      policyId === undefined ? undefined : eq(claims.policyId, policyId),
    );
    const [{ total }] = await db.select({ total: count() }).from(claims).where(where);
    const rows = await db
      .select()
      .from(claims)
      .where(where)
      .orderBy(desc(claims.incidentDate), claims.id)
      .limit(limit)
      .offset(offset);
    res.json({ items: await claimViews(db, rows), total });
  });

  router.post("/", async (req, res) => {
    const who = requireCaller(req);
    const input = parseBody(claimInput, req.body);
    if (!(await policyExists(db, input.policyId))) throw badRequest("unknown policy");
    const [row] = await db
      .insert(claims)
      .values({
        id: randomUUID(),
        policyId: input.policyId,
        summary: input.summary,
        cause: input.cause,
        incidentDate: input.incidentDate,
        fileBy: input.fileBy ?? null,
        status: "draft",
        claimantId: who.userId,
      })
      .returning();
    res.status(201).json(claimView(row, noTotals));
  });

  router.get("/:id", async (req, res) => {
    const row = await findClaim(db, req.params.id);
    res.json((await claimViews(db, [row]))[0]);
  });

  router.patch("/:id", async (req, res) => {
    const who = requireCaller(req);
    const claim = await findClaim(db, req.params.id);
    if (claim.claimantId !== who.userId) {
      throw new HttpError(403, "only the claimant may change this claim");
    }
    if (claim.status !== "draft") throw new HttpError(409, "only a draft claim can be changed");
    const patch = parseBody(claimPatch, req.body);
    const next = parseBody(claimInput, {
      policyId: claim.policyId,
      summary: claim.summary,
      cause: claim.cause,
      incidentDate: claim.incidentDate,
      fileBy: claim.fileBy,
      ...patch,
    });
    if (next.policyId !== claim.policyId && !(await policyExists(db, next.policyId))) {
      throw badRequest("unknown policy");
    }
    const [row] = await db
      .update(claims)
      .set({
        policyId: next.policyId,
        summary: next.summary,
        cause: next.cause,
        incidentDate: next.incidentDate,
        fileBy: next.fileBy ?? null,
      })
      .where(eq(claims.id, claim.id))
      .returning();
    res.json((await claimViews(db, [row]))[0]);
  });

  router.delete("/:id", async (req, res) => {
    requireRole(requireCaller(req), ["manager"], "delete a claim");
    const claim = await findClaim(db, req.params.id);
    // Items and assessments go with it: the foreign keys cascade.
    await db.delete(claims).where(eq(claims.id, claim.id));
    res.status(204).end();
  });

  router.get("/:id/claim-items", async (req, res) => {
    const claim = await findClaim(db, req.params.id);
    const rows = await db
      .select()
      .from(claimItems)
      .where(eq(claimItems.claimId, claim.id))
      .orderBy(claimItems.id);
    res.json(rows.map(itemView));
  });

  router.get("/:id/assessments", async (req, res) => {
    const claim = await findClaim(db, req.params.id);
    const rows = await db
      .select()
      .from(assessments)
      .where(eq(assessments.claimId, claim.id))
      .orderBy(assessments.id);
    res.json(rows.map(assessmentView));
  });

  router.post("/:id/:move", async (req, res) => {
    const name = req.params.move;
    const move = MOVES[name];
    if (!move) throw new HttpError(404, `there is no move called ${name}`);
    const who = requireCaller(req);
    const claim = await findClaim(db, req.params.id);
    if (move.roles) requireRole(who, move.roles, `${name} a claim`);
    if (move.owner && claim.claimantId !== who.userId) {
      throw new HttpError(403, `only the claimant may ${name} this claim`);
    }
    const status = claim.status as ClaimStatus;
    if (!move.from.includes(status)) {
      throw new HttpError(409, `cannot ${name} a claim that is ${status}`);
    }
    const totals = (await claimTotals(db, [claim.id])).get(claim.id) ?? noTotals;
    if (move.needsItems && totals.itemCount === 0) {
      throw new HttpError(409, "a claim with nothing on it cannot be sent in");
    }
    if (move.needsAssessment && totals.assessmentCount === 0) {
      throw new HttpError(409, "write an assessment before deciding the claim");
    }
    // The status check repeats in the UPDATE, so two moves at once cannot both win.
    const [updated] = await db
      .update(claims)
      .set({ status: move.to })
      .where(and(eq(claims.id, claim.id), inArray(claims.status, move.from)))
      .returning();
    if (!updated) throw new HttpError(409, "the claim changed while you were acting on it; reload it");
    if (move.notify) {
      await notifyPayments({
        type: move.notify === "approved" ? "claim.approved" : "claim.paid",
        claimId: claim.id,
        policyId: claim.policyId,
        claimedTotal: fromCents(totals.claimedCents),
      });
    }
    res.json((await claimViews(db, [updated]))[0]);
  });

  return router;
}
