import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, reviewers, reviews } from "../db/schema.ts";
import { reviewerCreateSchema, reviewerPatchSchema } from "../shared/reviewer.ts";
import type { Reviewer } from "../shared/reviewer.ts";
import { HttpError, parseBody, requireChair, serial } from "./http.ts";

export function reviewersRouter(db: Db) {
  const router = Router();

  const columns = {
    id: reviewers.id,
    userName: reviewers.userName,
    fullName: reviewers.fullName,
    organisationId: reviewers.organisationId,
  };

  async function find(id: string): Promise<Reviewer> {
    const rows = await db.select(columns).from(reviewers).where(eq(reviewers.id, id));
    const row = rows[0];
    if (!row) throw new HttpError(404, "Reviewer not found");
    return row;
  }

  async function assertOrganisation(id: string) {
    const rows = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
    if (rows.length === 0) throw new HttpError(400, "Unknown organisation");
  }

  async function assertUserNameFree(userName: string, exceptId?: string) {
    const match = sql`lower(${reviewers.userName}) = lower(${userName})`;
    const rows = await db
      .select({ id: reviewers.id })
      .from(reviewers)
      .where(exceptId ? and(match, ne(reviewers.id, exceptId)) : match);
    if (rows.length > 0) throw new HttpError(409, `The user name "${userName}" already belongs to a reviewer`);
  }

  async function hasScored(userName: string) {
    const rows = await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.reviewerId, userName)).limit(1);
    return rows.length > 0;
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(reviewers).orderBy(asc(reviewers.userName)));
  });

  router.post("/", async (req, res) => {
    requireChair(req);
    const input = parseBody(reviewerCreateSchema, req.body);
    const created = await serial(async () => {
      await assertOrganisation(input.organisationId);
      await assertUserNameFree(input.userName);
      const id = randomUUID();
      await db.insert(reviewers).values({ id, ...input });
      return find(id);
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireChair(req);
    const updated = await serial(async () => {
      const current = await find(req.params.id);
      const input = parseBody(reviewerPatchSchema, req.body);
      if (input.organisationId !== undefined) await assertOrganisation(input.organisationId);
      if (input.userName !== undefined && input.userName !== current.userName) {
        await assertUserNameFree(input.userName, current.id);
        if (await hasScored(current.userName)) {
          throw new HttpError(409, "A reviewer who has scored can't change user name");
        }
      }
      const changes: Partial<Omit<Reviewer, "id">> = {};
      if (input.userName !== undefined) changes.userName = input.userName;
      if (input.fullName !== undefined) changes.fullName = input.fullName;
      if (input.organisationId !== undefined) changes.organisationId = input.organisationId;
      if (Object.keys(changes).length > 0) {
        await db.update(reviewers).set(changes).where(eq(reviewers.id, current.id));
      }
      return find(current.id);
    });
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    requireChair(req);
    await serial(async () => {
      const current = await find(req.params.id);
      if (await hasScored(current.userName)) {
        throw new HttpError(409, "A reviewer who has scored can't be removed");
      }
      await db.delete(reviewers).where(eq(reviewers.id, current.id));
    });
    res.status(204).end();
  });

  return router;
}
