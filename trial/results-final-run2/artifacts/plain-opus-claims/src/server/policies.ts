import { randomUUID } from "node:crypto";
import express from "express";
import type { Router } from "express";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claims, policies } from "../db/schema.ts";
import { PRODUCTS, policyCreateSchema, policyPatchSchema } from "../shared/policies.ts";
import {
  conflict,
  forbidden,
  isUniqueViolation,
  notFound,
  parseBody,
  queryOneOf,
  requireCaller,
} from "./http.ts";
import { claimViews, findPolicy, policyViews } from "./views.ts";

export function policiesRouter(db: Db): Router {
  const router = express.Router();

  async function load(id: string) {
    const row = await findPolicy(db, id);
    if (!row) throw notFound(`No policy with id ${id}`);
    return row;
  }

  async function assertNumberFree(number: string, exceptId?: string) {
    const rows = await db
      .select({ id: policies.id })
      .from(policies)
      .where(exceptId ? and(eq(policies.number, number), ne(policies.id, exceptId)) : eq(policies.number, number));
    if (rows.length) throw conflict(`Policy number ${number} is already taken`);
  }

  router.get("/", async (req, res) => {
    const product = queryOneOf(req.query.product, PRODUCTS, "product");
    const rows = await db
      .select()
      .from(policies)
      .where(product ? eq(policies.product, product) : undefined)
      .orderBy(asc(policies.createdAt), asc(policies.id));
    res.json(await policyViews(db, rows));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(policyCreateSchema, req.body);
    await assertNumberFree(input.number);
    const id = randomUUID();
    try {
      await db.insert(policies).values({ id, ...input });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(`Policy number ${input.number} is already taken`);
      throw err;
    }
    const [view] = await policyViews(db, [await load(id)]);
    res.status(201).json(view);
  });

  router.get("/:id", async (req, res) => {
    const [view] = await policyViews(db, [await load(req.params.id)]);
    res.json(view);
  });

  router.get("/:id/claims", async (req, res) => {
    const policy = await load(req.params.id);
    const rows = await db
      .select()
      .from(claims)
      .where(eq(claims.policyId, policy.id))
      .orderBy(asc(claims.createdAt), asc(claims.id));
    res.json(await claimViews(db, rows));
  });

  router.patch("/:id", async (req, res) => {
    const policy = await load(req.params.id);
    const input = parseBody(policyPatchSchema, req.body);
    if (input.number !== undefined) await assertNumberFree(input.number, policy.id);
    if (Object.keys(input).length) {
      try {
        await db.update(policies).set(input).where(eq(policies.id, policy.id));
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict(`Policy number ${input.number} is already taken`);
        throw err;
      }
    }
    const [view] = await policyViews(db, [await load(policy.id)]);
    res.json(view);
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const policy = await load(req.params.id);
    if (caller.role !== "manager") throw forbidden("Only a manager may delete a policy");
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(claims)
      .where(eq(claims.policyId, policy.id));
    if (Number(n) > 0) throw conflict("This policy still has claims on it and can't be deleted");
    await db.delete(policies).where(eq(policies.id, policy.id));
    res.status(204).end();
  });

  return router;
}
