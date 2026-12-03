import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claims, policies } from "../db/schema.ts";
import { policyCreateSchema, policyUpdateSchema } from "../shared/policies.ts";
import { conflict, notFound, parseBody, requireCaller, requireRole, routeId } from "./http.ts";
import { findClaims, findPolicies, findPolicy } from "./queries.ts";

function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === "object"; i++) {
    if ((e as { code?: unknown }).code === "23505") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

export function policiesRouter(db: Db): Router {
  const r = Router();

  async function numberTaken(number: string, exceptId?: string) {
    const rows = await db
      .select({ id: policies.id })
      .from(policies)
      .where(exceptId ? and(eq(policies.number, number), ne(policies.id, exceptId)) : eq(policies.number, number));
    return rows.length > 0;
  }

  r.get("/", async (req, res) => {
    const product = typeof req.query.product === "string" ? req.query.product : undefined;
    res.json(await findPolicies(db, product !== undefined ? eq(policies.product, product) : undefined));
  });

  r.post("/", async (req, res) => {
    const input = parseBody(policyCreateSchema, req.body);
    if (await numberTaken(input.number)) throw conflict(`Policy number ${input.number} is already taken`);
    const id = randomUUID();
    try {
      await db.insert(policies).values({ id, ...input });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(`Policy number ${input.number} is already taken`);
      throw err;
    }
    res.status(201).json(await findPolicy(db, id));
  });

  r.get("/:id", async (req, res) => {
    const policy = await findPolicy(db, routeId(req));
    if (!policy) throw notFound("Policy not found");
    res.json(policy);
  });

  r.get("/:id/claims", async (req, res) => {
    const id = routeId(req);
    if (!(await findPolicy(db, id))) throw notFound("Policy not found");
    res.json((await findClaims(db, { policyId: id })).items);
  });

  r.patch("/:id", async (req, res) => {
    const id = routeId(req);
    if (!(await findPolicy(db, id))) throw notFound("Policy not found");
    const input = parseBody(policyUpdateSchema, req.body);
    if (input.number !== undefined && (await numberTaken(input.number, id))) {
      throw conflict(`Policy number ${input.number} is already taken`);
    }
    if (Object.keys(input).length > 0) {
      try {
        await db.update(policies).set(input).where(eq(policies.id, id));
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict(`Policy number ${input.number} is already taken`);
        throw err;
      }
    }
    res.json(await findPolicy(db, id));
  });

  r.delete("/:id", async (req, res) => {
    const caller = requireCaller(req, "delete a policy");
    requireRole(caller, ["manager"], "delete a policy");
    const id = routeId(req);
    const policy = await findPolicy(db, id);
    if (!policy) throw notFound("Policy not found");
    const [one] = await db.select({ id: claims.id }).from(claims).where(eq(claims.policyId, id)).limit(1);
    if (one) throw conflict("This policy still has claims and cannot be deleted");
    await db.delete(policies).where(eq(policies.id, id));
    res.status(204).end();
  });

  return r;
}
