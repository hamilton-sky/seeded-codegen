import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claims, policies } from "../db/schema.ts";
import {
  CLAIM_MOVES,
  claimCreateSchema,
  claimListQuerySchema,
  claimUpdateSchema,
  type Claim,
  type ClaimMove,
  type ClaimStatus,
} from "../shared/claims.ts";
import { zodMessage } from "../shared/common.ts";
import type { Caller, Role } from "../shared/roles.ts";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  parseBody,
  requireCaller,
  requireRole,
  routeId,
} from "./http.ts";
import type { PaymentsNotifier } from "./payments.ts";
import { assessmentsOf, findClaim, findClaims, itemsOf } from "./queries.ts";
import { assessments, claimItems } from "../db/schema.ts";

type MoveRule = {
  from: readonly ClaimStatus[];
  to: ClaimStatus;
  /** "owner" means the claimant; otherwise the roles allowed to make the move. */
  who: "owner" | readonly Role[];
  verb: string;
  check?: (claim: Claim) => string | null;
};

export const MOVES: Record<ClaimMove, MoveRule> = {
  submit: {
    from: ["draft"],
    to: "submitted",
    who: "owner",
    verb: "send in this claim",
    check: (c) => (c.itemCount === 0 ? "A claim with no items cannot be sent in" : null),
  },
  withdraw: { from: ["draft", "submitted"], to: "withdrawn", who: "owner", verb: "pull back this claim" },
  review: { from: ["submitted"], to: "in-review", who: ["adjuster"], verb: "start reviewing a claim" },
  approve: {
    from: ["in-review"],
    to: "approved",
    who: ["adjuster", "manager"],
    verb: "approve a claim",
    check: (c) => (c.assessmentCount === 0 ? "An assessment must be written before the claim is approved" : null),
  },
  deny: {
    from: ["in-review"],
    to: "denied",
    who: ["adjuster", "manager"],
    verb: "deny a claim",
    check: (c) => (c.assessmentCount === 0 ? "An assessment must be written before the claim is denied" : null),
  },
  appeal: { from: ["denied"], to: "in-review", who: "owner", verb: "appeal this claim" },
  pay: { from: ["approved"], to: "paid", who: ["finance"], verb: "pay out a claim" },
  lapse: { from: ["draft"], to: "lapsed", who: ["manager"], verb: "lapse a claim" },
};

export function assertOwner(caller: Caller, claim: Claim, what: string): void {
  if (caller.userId !== claim.claimantId) throw forbidden(`Only the person who opened this claim may ${what}`);
}

export function claimsRouter(db: Db, notify: PaymentsNotifier): Router {
  const r = Router();

  async function policyExists(id: string) {
    const rows = await db.select({ id: policies.id }).from(policies).where(eq(policies.id, id));
    return rows.length > 0;
  }

  async function loadClaim(id: string): Promise<Claim> {
    const claim = await findClaim(db, id);
    if (!claim) throw notFound("Claim not found");
    return claim;
  }

  r.get("/", async (req, res) => {
    const q = claimListQuerySchema.safeParse(req.query);
    if (!q.success) throw badRequest(zodMessage(q.error));
    const { limit, offset, ...filters } = q.data;
    res.json(await findClaims(db, filters, { limit, offset }));
  });

  r.post("/", async (req, res) => {
    const caller = requireCaller(req, "open a claim");
    const input = parseBody(claimCreateSchema, req.body);
    if (!(await policyExists(input.policyId))) throw badRequest("Unknown policy");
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
    res.status(201).json(await findClaim(db, id));
  });

  r.get("/:id", async (req, res) => {
    res.json(await loadClaim(routeId(req)));
  });

  r.get("/:id/claim-items", async (req, res) => {
    const claim = await loadClaim(routeId(req));
    res.json(await itemsOf(db, eq(claimItems.claimId, claim.id)));
  });

  r.get("/:id/assessments", async (req, res) => {
    const claim = await loadClaim(routeId(req));
    res.json(await assessmentsOf(db, eq(assessments.claimId, claim.id)));
  });

  r.patch("/:id", async (req, res) => {
    const caller = requireCaller(req, "change a claim");
    const claim = await loadClaim(routeId(req));
    assertOwner(caller, claim, "change its details");
    const input = parseBody(claimUpdateSchema, req.body);
    if (input.policyId !== undefined && !(await policyExists(input.policyId))) throw badRequest("Unknown policy");
    const set: Partial<typeof claims.$inferInsert> = {};
    if (input.policyId !== undefined) set.policyId = input.policyId;
    if (input.summary !== undefined) set.summary = input.summary;
    if (input.cause !== undefined) set.cause = input.cause;
    if (input.incidentDate !== undefined) set.incidentDate = input.incidentDate;
    if (input.fileBy !== undefined) set.fileBy = input.fileBy;
    if (Object.keys(set).length > 0) await db.update(claims).set(set).where(eq(claims.id, claim.id));
    res.json(await findClaim(db, claim.id));
  });

  r.delete("/:id", async (req, res) => {
    const caller = requireCaller(req, "delete a claim");
    requireRole(caller, ["manager"], "delete a claim");
    const claim = await loadClaim(routeId(req));
    // Items and assessments go with it (ON DELETE CASCADE).
    await db.delete(claims).where(eq(claims.id, claim.id));
    res.status(204).end();
  });

  r.post("/:id/:move", async (req, res) => {
    const move = req.params.move as ClaimMove;
    if (!(CLAIM_MOVES as readonly string[]).includes(move)) throw notFound(`Unknown move: ${String(req.params.move)}`);
    const rule = MOVES[move];
    const caller = requireCaller(req, rule.verb);
    if (rule.who !== "owner") requireRole(caller, rule.who, rule.verb);
    const claim = await loadClaim(routeId(req));
    if (rule.who === "owner") assertOwner(caller, claim, rule.verb.replace(" this claim", " it"));
    if (!rule.from.includes(claim.status)) {
      throw conflict(`A claim that is ${claim.status} cannot be moved by ${move}`);
    }
    const problem = rule.check?.(claim);
    if (problem) throw conflict(problem);
    const updated = await db
      .update(claims)
      .set({ status: rule.to })
      .where(and(eq(claims.id, claim.id), inArray(claims.status, [...rule.from])))
      .returning({ id: claims.id });
    if (updated.length === 0) throw conflict("The claim changed meanwhile; try again");
    const after = (await findClaim(db, claim.id))!;
    if (move === "approve" || move === "pay") {
      notify({
        event: move === "approve" ? "claim.approved" : "claim.paid",
        claimId: after.id,
        policyId: after.policyId,
        claimantId: after.claimantId,
        claimedTotal: after.claimedTotal,
        at: new Date().toISOString(),
      });
    }
    res.json(after);
  });

  return r;
}
