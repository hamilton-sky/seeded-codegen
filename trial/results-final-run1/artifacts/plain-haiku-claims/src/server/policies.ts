import { Router } from "express";
import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claims, policies } from "../db/schema.ts";
import { products, toCents, type Role } from "../shared/common.ts";
import { policyInput, policyPatch } from "../shared/policy.ts";
import { HttpError } from "./errors.ts";
import { badRequest, parseBody, queryValue } from "./http.ts";
import { requireCaller, requireRole } from "./identity.ts";
import { findPolicy } from "./lookups.ts";
import { claimViews, policyView, policyViews } from "./views.ts";

const STAFF: Role[] = ["adjuster", "finance", "manager"];

export function policiesRouter(db: Db): Router {
  const router = Router();

  async function assertNumberFree(number: string, exceptId: string | null): Promise<void> {
    const [other] = await db
      .select({ id: policies.id })
      .from(policies)
      .where(eq(policies.number, number))
      .limit(1);
    if (other && other.id !== exceptId) {
      throw new HttpError(409, `policy number ${number} is already taken`);
    }
  }

  router.get("/", async (req, res) => {
    const product = queryValue(req.query.product, "product");
    if (product !== undefined && !(products as readonly string[]).includes(product)) {
      throw badRequest("product must be car, home or travel");
    }
    const rows = await db
      .select()
      .from(policies)
      .where(product === undefined ? undefined : eq(policies.product, product))
      .orderBy(policies.number);
    res.json(await policyViews(db, rows));
  });

  router.post("/", async (req, res) => {
    requireRole(requireCaller(req), STAFF, "add a policy");
    const input = parseBody(policyInput, req.body);
    await assertNumberFree(input.number, null);
    const [row] = await db
      .insert(policies)
      .values({
        id: randomUUID(),
        number: input.number,
        holder: input.holder,
        product: input.product,
        coverageLimitCents: toCents(input.coverageLimit),
      })
      .returning();
    res.status(201).json(policyView(row, 0));
  });

  router.get("/:id", async (req, res) => {
    const row = await findPolicy(db, req.params.id);
    res.json((await policyViews(db, [row]))[0]);
  });

  router.patch("/:id", async (req, res) => {
    requireRole(requireCaller(req), STAFF, "change a policy");
    const row = await findPolicy(db, req.params.id);
    const patch = parseBody(policyPatch, req.body);
    if (patch.number !== undefined && patch.number !== row.number) {
      await assertNumberFree(patch.number, row.id);
    }
    const set: Partial<typeof policies.$inferInsert> = {};
    if (patch.number !== undefined) set.number = patch.number;
    if (patch.holder !== undefined) set.holder = patch.holder;
    if (patch.product !== undefined) set.product = patch.product;
    if (patch.coverageLimit !== undefined) set.coverageLimitCents = toCents(patch.coverageLimit);
    let updated = row;
    if (Object.keys(set).length > 0) {
      [updated] = await db.update(policies).set(set).where(eq(policies.id, row.id)).returning();
    }
    res.json((await policyViews(db, [updated]))[0]);
  });

  router.delete("/:id", async (req, res) => {
    requireRole(requireCaller(req), ["manager"], "delete a policy");
    const row = await findPolicy(db, req.params.id);
    const linked = await db
      .select({ id: claims.id })
      .from(claims)
      .where(eq(claims.policyId, row.id))
      .limit(1);
    if (linked.length > 0) throw new HttpError(409, "this policy still has claims on it");
    await db.delete(policies).where(eq(policies.id, row.id));
    res.status(204).end();
  });

  router.get("/:id/claims", async (req, res) => {
    const row = await findPolicy(db, req.params.id);
    const rows = await db
      .select()
      .from(claims)
      .where(eq(claims.policyId, row.id))
      .orderBy(desc(claims.incidentDate), claims.id);
    res.json(await claimViews(db, rows));
  });

  return router;
}
