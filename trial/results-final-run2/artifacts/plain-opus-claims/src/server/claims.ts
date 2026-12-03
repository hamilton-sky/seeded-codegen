import { randomUUID } from "node:crypto";
import express from "express";
import type { Router } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments, claimItems, claims } from "../db/schema.ts";
import {
  CAUSES,
  CLAIM_MOVES,
  CLAIM_STATUSES,
  claimCreateSchema,
  claimPatchSchema,
} from "../shared/claims.ts";
import type { Claim, ClaimMove, ClaimStatus } from "../shared/claims.ts";
import type { Caller } from "./http.ts";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  parseBody,
  queryInt,
  queryOneOf,
  queryValue,
  requireCaller,
} from "./http.ts";
import type { PaymentsNotifier } from "./payments.ts";
import type { ClaimRow } from "./views.ts";
import { assessmentView, claimItemView, claimView, claimViews, findClaim, findPolicy } from "./views.ts";

type MoveRule = {
  from: readonly ClaimStatus[];
  to: ClaimStatus;
  may: (caller: Caller, claim: ClaimRow) => boolean;
  refusal: string;
  check?: (claim: Claim) => string | null;
  notify?: "claim.approved" | "claim.paid";
};

const isClaimant = (c: Caller, claim: ClaimRow) => c.userId === claim.claimantId;
const isAdjusterOrManager = (c: Caller) => c.role === "adjuster" || c.role === "manager";

const needsAssessment = (claim: Claim) =>
  claim.assessmentCount > 0 ? null : "An adjuster must write an assessment before the claim is decided";

export const MOVES: Record<ClaimMove, MoveRule> = {
  submit: {
    from: ["draft"],
    to: "submitted",
    may: isClaimant,
    refusal: "Only the person who opened this claim may send it in",
    check: (claim) => (claim.itemCount > 0 ? null : "A claim can't be sent in with no items on it"),
  },
  withdraw: {
    from: ["draft", "submitted"],
    to: "withdrawn",
    may: isClaimant,
    refusal: "Only the person who opened this claim may pull it back",
  },
  review: {
    from: ["submitted"],
    to: "in-review",
    may: isAdjusterOrManager,
    refusal: "Only an adjuster may start the review",
  },
  approve: {
    from: ["in-review"],
    to: "approved",
    may: isAdjusterOrManager,
    refusal: "Only adjusters and managers may approve a claim",
    check: needsAssessment,
    notify: "claim.approved",
  },
  deny: {
    from: ["in-review"],
    to: "denied",
    may: isAdjusterOrManager,
    refusal: "Only adjusters and managers may deny a claim",
    check: needsAssessment,
  },
  appeal: {
    from: ["denied"],
    to: "in-review",
    may: isClaimant,
    refusal: "Only the person who opened this claim may appeal it",
  },
  pay: {
    from: ["approved"],
    to: "paid",
    may: (c) => c.role === "finance",
    refusal: "Only finance may pay out a claim",
    notify: "claim.paid",
  },
  lapse: {
    from: ["draft"],
    to: "lapsed",
    may: (c) => c.role === "manager",
    refusal: "Only a manager may lapse a claim by hand",
  },
};

const MOVE_NAMES: Record<ClaimMove, string> = {
  submit: "send in",
  withdraw: "pull back",
  review: "start reviewing",
  approve: "approve",
  deny: "deny",
  appeal: "appeal",
  pay: "pay out",
  lapse: "lapse",
};

export function claimsRouter(db: Db, notifyPayments: PaymentsNotifier): Router {
  const router = express.Router();

  async function load(id: string) {
    const row = await findClaim(db, id);
    if (!row) throw notFound(`No claim with id ${id}`);
    return row;
  }

  router.get("/", async (req, res) => {
    const status = queryOneOf(req.query.status, CLAIM_STATUSES, "status");
    const cause = queryOneOf(req.query.cause, CAUSES, "cause");
    const policyId = queryValue(req.query.policyId);
    const limit = queryInt(req.query.limit, 10, 1, 1000, "limit");
    const offset = queryInt(req.query.offset, 0, 0, Number.MAX_SAFE_INTEGER, "offset");
    const conditions: SQL[] = [];
    if (status) conditions.push(eq(claims.status, status));
    if (cause) conditions.push(eq(claims.cause, cause));
    if (policyId) conditions.push(eq(claims.policyId, policyId));
    const where = conditions.length ? and(...conditions) : undefined;
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(claims).where(where);
    const rows = await db
      .select()
      .from(claims)
      .where(where)
      .orderBy(asc(claims.createdAt), asc(claims.id))
      .limit(limit)
      .offset(offset);
    res.json({ items: await claimViews(db, rows), total: Number(n) });
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const input = parseBody(claimCreateSchema, req.body);
    if (!(await findPolicy(db, input.policyId))) throw badRequest(`policyId: no policy with id ${input.policyId}`);
    const id = randomUUID();
    await db.insert(claims).values({
      id,
      policyId: input.policyId,
      summary: input.summary,
      cause: input.cause,
      incidentDate: input.incidentDate,
      fileBy: input.fileBy ?? null,
      status: "draft",
      claimantId: caller.userId,
    });
    res.status(201).json(await claimView(db, await load(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(await claimView(db, await load(req.params.id)));
  });

  router.get("/:id/claim-items", async (req, res) => {
    const claim = await load(req.params.id);
    const rows = await db
      .select()
      .from(claimItems)
      .where(eq(claimItems.claimId, claim.id))
      .orderBy(asc(claimItems.createdAt), asc(claimItems.id));
    res.json(rows.map(claimItemView));
  });

  router.get("/:id/assessments", async (req, res) => {
    const claim = await load(req.params.id);
    const rows = await db
      .select()
      .from(assessments)
      .where(eq(assessments.claimId, claim.id))
      .orderBy(asc(assessments.createdAt), asc(assessments.id));
    res.json(rows.map(assessmentView));
  });

  router.patch("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const claim = await load(req.params.id);
    if (caller.userId !== claim.claimantId) throw forbidden("Only the person who opened this claim may change it");
    const input = parseBody(claimPatchSchema, req.body);
    const changes: Partial<typeof claims.$inferInsert> = {};
    if (input.summary !== undefined) changes.summary = input.summary;
    if (input.cause !== undefined) changes.cause = input.cause;
    if (input.incidentDate !== undefined) changes.incidentDate = input.incidentDate;
    if (input.fileBy !== undefined) changes.fileBy = input.fileBy;
    if (Object.keys(changes).length) await db.update(claims).set(changes).where(eq(claims.id, claim.id));
    res.json(await claimView(db, await load(claim.id)));
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const claim = await load(req.params.id);
    if (caller.role !== "manager") throw forbidden("Only a manager may delete a claim");
    await db.transaction(async (tx) => {
      await tx.delete(claimItems).where(eq(claimItems.claimId, claim.id));
      await tx.delete(assessments).where(eq(assessments.claimId, claim.id));
      await tx.delete(claims).where(eq(claims.id, claim.id));
    });
    res.status(204).end();
  });

  router.post("/:id/:move", async (req, res) => {
    const move = req.params.move as ClaimMove;
    if (!(CLAIM_MOVES as readonly string[]).includes(move)) throw notFound(`Unknown claim action ${req.params.move}`);
    const rule = MOVES[move];
    const caller = requireCaller(req);
    const claim = await load(req.params.id);
    if (!rule.may(caller, claim)) throw forbidden(rule.refusal);
    if (!rule.from.includes(claim.status as ClaimStatus)) {
      throw conflict(`A claim that is ${claim.status} can't be ${pastTense(move)}`);
    }
    const before = await claimView(db, claim);
    const problem = rule.check?.(before);
    if (problem) throw conflict(problem);
    const updated = await db
      .update(claims)
      .set({ status: rule.to })
      .where(and(eq(claims.id, claim.id), eq(claims.status, claim.status)))
      .returning();
    if (!updated.length) throw conflict(`The claim changed while trying to ${MOVE_NAMES[move]} it; try again`);
    const view = await claimView(db, await load(claim.id));
    if (rule.notify) {
      try {
        await notifyPayments({ type: rule.notify, claim: view });
      } catch (err) {
        console.error("Could not tell the payments system:", err);
      }
    }
    res.json(view);
  });

  return router;
}

function pastTense(move: ClaimMove): string {
  switch (move) {
    case "submit":
      return "sent in";
    case "withdraw":
      return "pulled back";
    case "review":
      return "put under review";
    case "approve":
      return "approved";
    case "deny":
      return "denied";
    case "appeal":
      return "appealed";
    case "pay":
      return "paid";
    case "lapse":
      return "lapsed";
  }
}
