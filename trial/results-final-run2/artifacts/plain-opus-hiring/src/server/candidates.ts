import { Router } from "express";
import { and, asc, eq, ne, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { applications, candidates } from "../db/schema.ts";
import { candidateCreateSchema, candidateUpdateSchema } from "../shared/candidates.ts";
import { conflict, handle, notFound, param, parseBody, queryString, requireRole, serialized } from "./http.ts";
import { candidatesWithCounts, listApplications, loadCandidate } from "./store.ts";

async function emailTaken(db: Db, email: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${candidates.email}) = lower(${email})`;
  const rows = await db
    .select({ id: candidates.id })
    .from(candidates)
    .where(exceptId ? and(same, ne(candidates.id, exceptId)) : same);
  return rows.length > 0;
}

export function candidatesRouter(db: Db): Router {
  const router = Router();

  router.get(
    "/",
    handle(async (req, res) => {
      const filters: SQL[] = [];
      const source = queryString(req, "source");
      if (source !== undefined && source !== "") filters.push(eq(candidates.source, source));
      const rows = await db
        .select()
        .from(candidates)
        .where(filters.length ? and(...filters) : undefined)
        .orderBy(asc(candidates.createdAt), asc(candidates.id));
      res.json(await candidatesWithCounts(db, rows));
    }),
  );

  router.post(
    "/",
    handle(async (req, res) => {
      const input = parseBody(candidateCreateSchema, req.body);
      const id = randomUUID();
      await serialized(async () => {
        if (await emailTaken(db, input.email)) throw conflict("A candidate with that email already exists");
        await db.insert(candidates).values({
          id,
          fullName: input.fullName,
          email: input.email,
          source: input.source,
          phone: input.phone ?? null,
        });
      });
      res.status(201).json(await loadCandidate(db, id));
    }),
  );

  router.get(
    "/:id",
    handle(async (req, res) => {
      const c = await loadCandidate(db, param(req, "id"));
      if (!c) throw notFound("Candidate not found");
      res.json(c);
    }),
  );

  router.get(
    "/:id/applications",
    handle(async (req, res) => {
      const id = param(req, "id");
      if (!(await loadCandidate(db, id))) throw notFound("Candidate not found");
      const { items } = await listApplications(db, eq(applications.candidateId, id));
      res.json(items);
    }),
  );

  router.patch(
    "/:id",
    handle(async (req, res) => {
      requireRole(req, ["recruiter", "manager"], "change candidates");
      const id = param(req, "id");
      const result = await serialized(async () => {
        if (!(await loadCandidate(db, id))) throw notFound("Candidate not found");
        const input = parseBody(candidateUpdateSchema, req.body);
        const set: Partial<typeof candidates.$inferInsert> = {};
        if (input.fullName !== undefined) set.fullName = input.fullName;
        if (input.email !== undefined) {
          if (await emailTaken(db, input.email, id)) throw conflict("A candidate with that email already exists");
          set.email = input.email;
        }
        if (input.source !== undefined) set.source = input.source;
        if (input.phone !== undefined) set.phone = input.phone;
        if (Object.keys(set).length) await db.update(candidates).set(set).where(eq(candidates.id, id));
        return loadCandidate(db, id);
      });
      res.json(result);
    }),
  );

  router.delete(
    "/:id",
    handle(async (req, res) => {
      requireRole(req, ["manager"], "delete candidates");
      const id = param(req, "id");
      await serialized(async () => {
        if (!(await loadCandidate(db, id))) throw notFound("Candidate not found");
        // Applications and their interview write-ups go with the candidate (ON DELETE CASCADE).
        await db.delete(candidates).where(eq(candidates.id, id));
      });
      res.status(204).end();
    }),
  );

  return router;
}
