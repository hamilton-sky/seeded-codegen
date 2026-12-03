import { Router } from "express";
import { and, asc, eq, notInArray, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { applications, interviews, openings } from "../db/schema.ts";
import {
  applicationCreateSchema,
  applicationUpdateSchema,
  type Application,
  type ApplicationAction,
} from "../shared/applications.ts";
import type { StaffRole } from "../shared/users.ts";
import {
  badRequest,
  conflict,
  handle,
  notFound,
  param,
  parseBody,
  queryString,
  requireRole,
  serialized,
} from "./http.ts";
import type { HrNotifier } from "./hr.ts";
import { listApplications, loadApplication, loadCandidate, loadOpening, publicApplication, toInterview } from "./store.ts";

const undecided: Application["stage"][] = ["applied", "screening", "interview", "offer"];

const moves: Record<ApplicationAction, { roles: StaffRole[] | null; from: Application["stage"][]; to: Application["stage"] }> = {
  screen: { roles: ["recruiter", "manager"], from: ["applied"], to: "screening" },
  invite: { roles: ["recruiter", "manager"], from: ["screening"], to: "interview" },
  offer: { roles: ["manager"], from: ["interview"], to: "offer" },
  hire: { roles: ["manager"], from: ["offer"], to: "hired" },
  reject: { roles: ["recruiter", "manager"], from: undecided, to: "rejected" },
  withdraw: { roles: null, from: undecided, to: "withdrawn" },
};

function parseNonNegativeInt(raw: string | undefined, name: string, fallback: number): number {
  if (raw === undefined || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw badRequest(`${name} must be a whole number of 0 or more`);
  return Number(raw);
}

export function applicationsRouter(db: Db, notifyHr: HrNotifier): Router {
  const router = Router();

  router.get(
    "/",
    handle(async (req, res) => {
      const filters: SQL[] = [];
      const stage = queryString(req, "stage");
      const openingId = queryString(req, "openingId");
      const candidateId = queryString(req, "candidateId");
      if (stage) filters.push(eq(applications.stage, stage));
      if (openingId) filters.push(eq(applications.openingId, openingId));
      if (candidateId) filters.push(eq(applications.candidateId, candidateId));
      const limit = parseNonNegativeInt(queryString(req, "limit"), "limit", 20);
      const offset = parseNonNegativeInt(queryString(req, "offset"), "offset", 0);
      res.json(await listApplications(db, filters.length ? and(...filters) : undefined, limit, offset));
    }),
  );

  router.post(
    "/",
    handle(async (req, res) => {
      const input = parseBody(applicationCreateSchema, req.body);
      const id = randomUUID();
      await serialized(async () => {
        const opening = await loadOpening(db, input.openingId);
        if (!opening) throw badRequest("Unknown role: openingId does not name a role");
        const candidate = await loadCandidate(db, input.candidateId);
        if (!candidate) throw badRequest("Unknown candidate: candidateId does not name a candidate");
        if (opening.status !== "open") throw conflict(`Applications are taken only while a role is open; this one is ${opening.status}`);
        const active = await db
          .select({ id: applications.id })
          .from(applications)
          .where(
            and(
              eq(applications.openingId, input.openingId),
              eq(applications.candidateId, input.candidateId),
              notInArray(applications.stage, ["rejected", "withdrawn"]),
            ),
          );
        if (active.length) throw conflict("This candidate has already applied to this role");
        await db.insert(applications).values({
          id,
          openingId: input.openingId,
          candidateId: input.candidateId,
          coverNote: input.coverNote ?? null,
          stage: "applied",
        });
      });
      const created = await loadApplication(db, id);
      notifyHr({
        type: "application.created",
        applicationId: id,
        openingId: input.openingId,
        candidateId: input.candidateId,
        at: new Date().toISOString(),
      });
      res.status(201).json(created && publicApplication(created));
    }),
  );

  router.get(
    "/:id",
    handle(async (req, res) => {
      const a = await loadApplication(db, param(req, "id"));
      if (!a) throw notFound("Application not found");
      res.json(publicApplication(a));
    }),
  );

  router.get(
    "/:id/interviews",
    handle(async (req, res) => {
      const id = param(req, "id");
      if (!(await loadApplication(db, id))) throw notFound("Application not found");
      const rows = await db
        .select()
        .from(interviews)
        .where(eq(interviews.applicationId, id))
        .orderBy(asc(interviews.createdAt), asc(interviews.id));
      res.json(rows.map(toInterview));
    }),
  );

  router.patch(
    "/:id",
    handle(async (req, res) => {
      requireRole(req, ["recruiter", "manager"], "change applications");
      const id = param(req, "id");
      const result = await serialized(async () => {
        if (!(await loadApplication(db, id))) throw notFound("Application not found");
        const input = parseBody(applicationUpdateSchema, req.body);
        if (input.coverNote !== undefined) {
          await db.update(applications).set({ coverNote: input.coverNote }).where(eq(applications.id, id));
        }
        return loadApplication(db, id);
      });
      res.json(result && publicApplication(result));
    }),
  );

  router.delete(
    "/:id",
    handle(async (req, res) => {
      requireRole(req, ["manager"], "delete applications");
      const id = param(req, "id");
      await serialized(async () => {
        if (!(await loadApplication(db, id))) throw notFound("Application not found");
        await db.delete(applications).where(eq(applications.id, id));
      });
      res.status(204).end();
    }),
  );

  for (const action of Object.keys(moves) as ApplicationAction[]) {
    const move = moves[action];
    router.post(
      `/:id/${action}`,
      handle(async (req, res) => {
        if (move.roles) requireRole(req, move.roles, `${action} applications`);
        const id = param(req, "id");
        let hired: Application | null = null;
        const result = await serialized(async () => {
          const current = await loadApplication(db, id);
          if (!current) throw notFound("Application not found");
          if (!move.from.includes(current.stage)) {
            throw conflict(`Can't ${action} an application that is ${current.stage}`);
          }
          if (action === "offer" && current.passCount < 2) {
            throw conflict("An offer needs at least two interviews that passed the candidate");
          }
          if (action === "hire") {
            const opening = await loadOpening(db, current.openingId);
            if (!opening || opening.status !== "open") {
              throw conflict(`You can only hire into a role that is open; this one is ${opening?.status ?? "gone"}`);
            }
          }
          await db
            .update(applications)
            .set(action === "offer" ? { stage: move.to, offerMade: true } : { stage: move.to })
            .where(eq(applications.id, id));
          if (action === "hire") {
            const opening = await loadOpening(db, current.openingId);
            if (opening && opening.status === "open" && opening.hiredCount >= opening.headcount) {
              await db.update(openings).set({ status: "filled" }).where(eq(openings.id, opening.id));
            }
          }
          const after = await loadApplication(db, id);
          if (action === "hire" && after) hired = publicApplication(after);
          return after;
        });
        if (hired) {
          const h: Application = hired;
          notifyHr({
            type: "candidate.hired",
            applicationId: h.id,
            openingId: h.openingId,
            candidateId: h.candidateId,
            at: new Date().toISOString(),
          });
        }
        res.json(result && publicApplication(result));
      }),
    );
  }

  return router;
}
