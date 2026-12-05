import express from "express";
import { randomUUID } from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, proposals, reviews } from "../db/schema.ts";
import { proposalCreate, proposalUpdate } from "../shared/proposals.ts";
import type { ProposalStatus } from "../shared/proposals.ts";
import { HttpError, parseBody, requireChair, requireUser } from "./http.ts";
import { loadProposal, proposalJson, proposalOut, reviewAggs, reviewJson } from "./proposal-data.ts";

const REVIEWS_NEEDED = 3;

export function proposalsRouter(db: Db): express.Router {
  const router = express.Router();

  async function assertOrg(id: string): Promise<void> {
    const [o] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
    if (!o) throw new HttpError(400, "Unknown organisation");
  }

  async function setStatus(id: string, status: ProposalStatus) {
    const [p] = await db.update(proposals).set({ status }).where(eq(proposals.id, id)).returning();
    return p;
  }

  router.get("/", async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const str = (k: string): string | undefined => {
      const v = query[k];
      if (v === undefined) return undefined;
      if (typeof v !== "string") throw new HttpError(400, `${k} must be given once`);
      return v.trim() === "" ? undefined : v.trim();
    };
    const num = (k: string): number | undefined => {
      const v = str(k);
      if (v === undefined) return undefined;
      const n = Number(v);
      if (!Number.isFinite(n)) throw new HttpError(400, `${k} must be a number`);
      return n;
    };
    const int = (k: string, fallback: number): number => {
      const n = num(k);
      if (n === undefined) return fallback;
      if (!Number.isInteger(n) || n < 0 || n > 1000) throw new HttpError(400, `${k} must be a whole number from 0 to 1000`);
      return n;
    };

    const q = str("q");
    const status = str("status");
    const organisationId = str("organisationId");
    const amountMin = num("amountRequested.gte");
    const amountMax = num("amountRequested.lte");
    const scoreMin = num("averageScore.gte");
    const limit = int("limit", 10);
    const offset = int("offset", 0);

    const rows = await db.select().from(proposals).orderBy(desc(proposals.createdAt), desc(proposals.id));
    const aggs = await reviewAggs(db);
    let items = rows.map((p) => proposalJson(p, aggs.get(p.id)));

    if (status) {
      const wanted = status.split(",").map((s) => s.trim());
      items = items.filter((p) => wanted.includes(p.status));
    }
    if (organisationId) items = items.filter((p) => p.organisationId === organisationId);
    if (amountMin !== undefined) items = items.filter((p) => p.amountRequested >= amountMin);
    if (amountMax !== undefined) items = items.filter((p) => p.amountRequested <= amountMax);
    if (scoreMin !== undefined) items = items.filter((p) => p.averageScore !== null && p.averageScore >= scoreMin);
    if (q) {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      items = items.filter((p) => {
        const hay = `${p.title}\n${p.summary}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
    }

    res.json({ items: items.slice(offset, offset + limit), total: items.length });
  });

  router.post("/", async (req, res) => {
    const user = requireUser(req);
    const body = parseBody(proposalCreate, req.body);
    await assertOrg(body.organisationId);
    const [p] = await db
      .insert(proposals)
      .values({
        id: randomUUID(),
        organisationId: body.organisationId,
        title: body.title,
        summary: body.summary,
        amountCents: Math.round(body.amountRequested * 100),
        status: "draft",
        applicantId: user,
      })
      .returning();
    res.status(201).json(proposalJson(p, undefined));
  });

  router.get("/:id", async (req, res) => {
    res.json(await proposalOut(db, await loadProposal(db, req.params.id)));
  });

  router.get("/:id/reviews", async (req, res) => {
    const p = await loadProposal(db, req.params.id);
    const rows = await db
      .select()
      .from(reviews)
      .where(eq(reviews.proposalId, p.id))
      .orderBy(asc(reviews.createdAt), asc(reviews.id));
    res.json(rows.map(reviewJson));
  });

  router.patch("/:id", async (req, res) => {
    const user = requireUser(req);
    const p = await loadProposal(db, req.params.id);
    if (p.applicantId !== user) throw new HttpError(403, "Only the applicant may change this application");
    if (p.status !== "draft") throw new HttpError(409, `Only a draft can be changed; this application is ${p.status}`);
    const body = parseBody(proposalUpdate, req.body);
    const set: Partial<typeof proposals.$inferInsert> = {};
    if (body.organisationId !== undefined) {
      await assertOrg(body.organisationId);
      set.organisationId = body.organisationId;
    }
    if (body.title !== undefined) set.title = body.title;
    if (body.summary !== undefined) set.summary = body.summary;
    if (body.amountRequested !== undefined) set.amountCents = Math.round(body.amountRequested * 100);
    let updated = p;
    if (Object.keys(set).length > 0) {
      [updated] = await db.update(proposals).set(set).where(eq(proposals.id, p.id)).returning();
    }
    res.json(await proposalOut(db, updated));
  });

  router.delete("/:id", async (req, res) => {
    const user = requireUser(req);
    const p = await loadProposal(db, req.params.id);
    if (p.applicantId !== user) throw new HttpError(403, "Only the applicant may delete this application");
    if (p.status !== "draft") throw new HttpError(409, `Only a draft can be deleted; this application is ${p.status}`);
    await db.delete(proposals).where(eq(proposals.id, p.id));
    res.status(204).end();
  });

  router.post("/:id/submit", async (req, res) => {
    const user = requireUser(req);
    const p = await loadProposal(db, req.params.id);
    if (p.applicantId !== user) throw new HttpError(403, "Only the applicant may submit this application");
    if (p.status !== "draft") throw new HttpError(409, `Only a draft can be submitted; this application is ${p.status}`);
    res.json(await proposalOut(db, await setStatus(p.id, "submitted")));
  });

  router.post("/:id/review", async (req, res) => {
    requireChair(req);
    const p = await loadProposal(db, req.params.id);
    if (p.status !== "submitted") {
      throw new HttpError(409, `Only a submitted application can be sent for review; this one is ${p.status}`);
    }
    res.json(await proposalOut(db, await setStatus(p.id, "in-review")));
  });

  async function decide(id: string, to: "funded" | "declined") {
    const p = await loadProposal(db, id);
    if (p.status !== "in-review") throw new HttpError(409, `Only an application under review can be decided; this one is ${p.status}`);
    const out = await proposalOut(db, p);
    if (out.reviewCount < REVIEWS_NEEDED) {
      throw new HttpError(409, `An application needs ${REVIEWS_NEEDED} scores before it is decided; it has ${out.reviewCount}`);
    }
    if (to === "funded" && (out.averageScore ?? 0) < 7) {
      throw new HttpError(409, `Only an application averaging at least 7 can be funded; this one averages ${out.averageScore}`);
    }
    return proposalOut(db, await setStatus(p.id, to));
  }

  router.post("/:id/fund", async (req, res) => {
    requireChair(req);
    res.json(await decide(req.params.id, "funded"));
  });

  router.post("/:id/decline", async (req, res) => {
    requireChair(req);
    res.json(await decide(req.params.id, "declined"));
  });

  router.post("/:id/withdraw", async (req, res) => {
    const user = requireUser(req);
    const p = await loadProposal(db, req.params.id);
    if (p.applicantId !== user) throw new HttpError(403, "Only the applicant may withdraw this application");
    if (p.status !== "draft" && p.status !== "submitted") {
      throw new HttpError(409, `Only an application not yet under review can be withdrawn; this one is ${p.status}`);
    }
    res.json(await proposalOut(db, await setStatus(p.id, "withdrawn")));
  });

  return router;
}
