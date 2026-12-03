import { Router } from "express";
import { and, asc, count, eq, notInArray, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { applications, interviews } from "../db/schema.ts";
import {
  applicationCreateSchema,
  applicationListQuerySchema,
  applicationUpdateSchema,
  finalStages,
  type ApplicationMove,
  type Stage,
} from "../shared/applications.ts";
import { firstIssueMessage } from "../shared/common.ts";
import { interviewView } from "./views.ts";
import {
  badRequest,
  conflict,
  parseBody,
  requireRole,
  requireUser,
  type StaffRole,
} from "./http.ts";
import { notifyHr } from "./hr.ts";
import {
  applicationView,
  applicationViews,
  findCandidate,
  findOpening,
  getApplication,
  getOpening,
  syncFilled,
} from "./views.ts";

type MoveRule = {
  from: readonly Stage[];
  to: Stage;
  /** Staff roles allowed, or null when anyone who says who they are may. */
  roles: readonly StaffRole[] | null;
  what: string;
};

const open: readonly Stage[] = ["applied", "screening", "interview", "offer"];

const moves: Record<ApplicationMove, MoveRule> = {
  screen: { from: ["applied"], to: "screening", roles: ["recruiter", "manager"], what: "start screening" },
  invite: { from: ["screening"], to: "interview", roles: ["recruiter", "manager"], what: "invite to interview" },
  offer: { from: ["interview"], to: "offer", roles: ["manager"], what: "make an offer" },
  hire: { from: ["offer"], to: "hired", roles: ["manager"], what: "hire" },
  reject: { from: open, to: "rejected", roles: ["recruiter", "manager"], what: "reject an application" },
  withdraw: { from: open, to: "withdrawn", roles: null, what: "withdraw an application" },
};

export function applicationsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const parsed = applicationListQuerySchema.safeParse(req.query);
    if (!parsed.success) throw badRequest(firstIssueMessage(parsed.error));
    const q = parsed.data;
    const where: SQL[] = [];
    if (q.stage !== undefined) where.push(eq(applications.stage, q.stage));
    if (q.openingId !== undefined) where.push(eq(applications.openingId, q.openingId));
    if (q.candidateId !== undefined) where.push(eq(applications.candidateId, q.candidateId));
    const filter = and(...where);
    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(applications)
      .where(filter);
    const rows = await db
      .select()
      .from(applications)
      .where(filter)
      .orderBy(asc(applications.createdAt), asc(applications.id))
      .limit(q.limit)
      .offset(q.offset);
    res.json({ items: await applicationViews(db, rows), total });
  });

  router.post("/", async (req, res) => {
    requireUser(req);
    const body = parseBody(applicationCreateSchema, req.body);
    const opening = await findOpening(db, body.openingId);
    if (!opening) throw badRequest(`Unknown role ${body.openingId}`);
    const candidate = await findCandidate(db, body.candidateId);
    if (!candidate) throw badRequest(`Unknown candidate ${body.candidateId}`);
    if (opening.status !== "open") {
      throw conflict(`Applications are taken only while a role is open; this one is ${opening.status}`);
    }
    const [active] = await db
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.openingId, opening.id),
          eq(applications.candidateId, candidate.id),
          notInArray(applications.stage, ["rejected", "withdrawn"]),
        ),
      )
      .limit(1);
    if (active) throw conflict("This candidate has already applied to this role");
    const [row] = await db
      .insert(applications)
      .values({
        id: randomUUID(),
        openingId: opening.id,
        candidateId: candidate.id,
        coverNote: body.coverNote ?? null,
        stage: "applied",
        createdAt: new Date().toISOString(),
      })
      .returning();
    const view = await applicationView(db, row!);
    notifyHr("application.created", {
      applicationId: view.id,
      openingId: opening.id,
      roleTitle: opening.title,
      candidateId: candidate.id,
      candidateName: candidate.fullName,
      candidateEmail: candidate.email,
    });
    res.status(201).json(view);
  });

  router.get("/:id", async (req, res) => {
    res.json(await applicationView(db, await getApplication(db, req.params.id)));
  });

  router.get("/:id/interviews", async (req, res) => {
    const app = await getApplication(db, req.params.id);
    const rows = await db
      .select()
      .from(interviews)
      .where(eq(interviews.applicationId, app.id))
      .orderBy(asc(interviews.createdAt), asc(interviews.id));
    res.json(rows.map(interviewView));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["recruiter", "manager"], "change an application");
    const existing = await getApplication(db, req.params.id);
    const body = parseBody(applicationUpdateSchema, req.body);
    if (body.coverNote !== undefined) {
      await db
        .update(applications)
        .set({ coverNote: body.coverNote })
        .where(eq(applications.id, existing.id));
    }
    res.json(await applicationView(db, await getApplication(db, existing.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"], "delete an application");
    const existing = await getApplication(db, req.params.id);
    await db.delete(applications).where(eq(applications.id, existing.id));
    res.status(204).end();
  });

  for (const [move, rule] of Object.entries(moves) as [ApplicationMove, MoveRule][]) {
    router.post(`/:id/${move}`, async (req, res) => {
      if (rule.roles) requireRole(req, rule.roles, rule.what);
      else requireUser(req);
      const existing = await getApplication(db, req.params.id);
      const stage = existing.stage as Stage;
      if (!rule.from.includes(stage)) {
        throw conflict(
          finalStages.includes(stage)
            ? `This application is ${stage} and doesn't move again`
            : `An application at ${stage} can't be moved with ${move}`,
        );
      }
      if (move === "offer") {
        const view = await applicationView(db, existing);
        if (view.passCount < 2) {
          throw conflict("An offer needs at least two interviews that passed the candidate");
        }
      }
      if (move === "hire") {
        const opening = await getOpening(db, existing.openingId);
        if (opening.status !== "open") {
          throw conflict(`You can only hire into an open role; this one is ${opening.status}`);
        }
      }
      await db.update(applications).set({ stage: rule.to }).where(eq(applications.id, existing.id));
      if (move === "hire") {
        await syncFilled(db, existing.openingId);
        const opening = await getOpening(db, existing.openingId);
        const candidate = await findCandidate(db, existing.candidateId);
        notifyHr("application.hired", {
          applicationId: existing.id,
          openingId: opening.id,
          roleTitle: opening.title,
          candidateId: existing.candidateId,
          candidateName: candidate?.fullName,
          candidateEmail: candidate?.email,
        });
      }
      res.json(await applicationView(db, await getApplication(db, existing.id)));
    });
  }

  return router;
}
