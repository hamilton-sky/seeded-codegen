import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, reviewers, reviews } from "../db/schema.ts";
import { reviewerCreate, reviewerUpdate, type Reviewer } from "../shared/reviewers.ts";
import { badRequest, conflict, isUniqueViolation, notFound, param, parseBody, requireChair, serial } from "./http.ts";

const columns = {
  id: reviewers.id,
  userName: reviewers.userName,
  fullName: reviewers.fullName,
  organisationId: reviewers.organisationId,
};

export function reviewersRouter(db: Db): Router {
  const r = Router();

  async function getOne(id: string): Promise<Reviewer> {
    const [row] = await db.select(columns).from(reviewers).where(eq(reviewers.id, id));
    if (!row) throw notFound(`Reviewer ${id} not found`);
    return row;
  }

  async function checkOrganisation(id: string) {
    const [o] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
    if (!o) throw badRequest(`Organisation ${id} does not exist`);
  }

  async function userNameTaken(userName: string, exceptId?: string) {
    const rows = await db.select({ id: reviewers.id }).from(reviewers).where(sql`lower(${reviewers.userName}) = lower(${userName})`);
    return rows.some((x) => x.id !== exceptId);
  }

  r.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(reviewers).orderBy(asc(reviewers.seq)));
  });

  r.get("/:id", async (req, res) => {
    res.json(await getOne(param(req, "id")));
  });

  r.post("/", async (req, res) => {
    requireChair(req);
    const body = parseBody(reviewerCreate, req.body);
    const row = await serial(async () => {
      await checkOrganisation(body.organisationId);
      if (await userNameTaken(body.userName)) throw conflict(`User name "${body.userName}" is already a reviewer`);
      const id = randomUUID();
      try {
        await db.insert(reviewers).values({ id, ...body });
      } catch (e) {
        if (isUniqueViolation(e)) throw conflict(`User name "${body.userName}" is already a reviewer`);
        throw e;
      }
      return getOne(id);
    });
    res.status(201).json(row);
  });

  r.patch("/:id", async (req, res) => {
    requireChair(req);
    const id = param(req, "id");
    const current = await getOne(id);
    const body = parseBody(reviewerUpdate, req.body);
    const row = await serial(async () => {
      if (body.organisationId !== undefined) await checkOrganisation(body.organisationId);
      if (body.userName !== undefined && (await userNameTaken(body.userName, id)))
        throw conflict(`User name "${body.userName}" is already a reviewer`);
      if (body.userName !== undefined && body.userName !== current.userName) {
        const [scored] = await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.reviewerId, current.userName)).limit(1);
        if (scored) throw conflict("This reviewer has scored applications; their user name cannot change");
      }
      const values: Partial<typeof reviewers.$inferInsert> = {};
      if (body.userName !== undefined) values.userName = body.userName;
      if (body.fullName !== undefined) values.fullName = body.fullName;
      if (body.organisationId !== undefined) values.organisationId = body.organisationId;
      if (Object.keys(values).length) await db.update(reviewers).set(values).where(eq(reviewers.id, id));
      return getOne(id);
    });
    res.json(row);
  });

  r.delete("/:id", async (req, res) => {
    requireChair(req);
    const id = param(req, "id");
    const current = await getOne(id);
    await serial(async () => {
      const [scored] = await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.reviewerId, current.userName)).limit(1);
      if (scored) throw conflict("This reviewer has scored applications and cannot be removed");
      await db.delete(reviewers).where(eq(reviewers.id, id));
    });
    res.status(204).end();
  });

  return r;
}
