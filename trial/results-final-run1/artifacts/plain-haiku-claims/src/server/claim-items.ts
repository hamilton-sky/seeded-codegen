import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claimItems } from "../db/schema.ts";
import { toCents } from "../shared/common.ts";
import { itemInput, itemPatch } from "../shared/claim-item.ts";
import { HttpError } from "./errors.ts";
import { badRequest, parseBody, queryValue } from "./http.ts";
import { requireCaller, type Caller } from "./identity.ts";
import { claimExists, findClaim, findItem } from "./lookups.ts";
import { itemView } from "./views.ts";

/** Items belong to the claimant and are frozen once the claim has been sent in. */
function assertCanChangeItems(who: Caller, claim: { claimantId: string; status: string }): void {
  if (claim.claimantId !== who.userId) {
    throw new HttpError(403, "only the claimant may change this claim's items");
  }
  if (claim.status !== "draft") {
    throw new HttpError(409, "items are frozen once a claim has been sent in");
  }
}

export function claimItemsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const claimId = queryValue(req.query.claimId, "claimId");
    const rows = await db
      .select()
      .from(claimItems)
      .where(claimId === undefined ? undefined : eq(claimItems.claimId, claimId))
      .orderBy(claimItems.id);
    res.json(rows.map(itemView));
  });

  router.post("/", async (req, res) => {
    const who = requireCaller(req);
    const input = parseBody(itemInput, req.body);
    if (!(await claimExists(db, input.claimId))) throw badRequest("unknown claim");
    const claim = await findClaim(db, input.claimId);
    assertCanChangeItems(who, claim);
    const [row] = await db
      .insert(claimItems)
      .values({
        id: randomUUID(),
        claimId: claim.id,
        description: input.description,
        quantity: input.quantity,
        unitPriceCents: toCents(input.unitPrice),
        addedBy: who.userId,
      })
      .returning();
    res.status(201).json(itemView(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(itemView(await findItem(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const who = requireCaller(req);
    const item = await findItem(db, req.params.id);
    assertCanChangeItems(who, await findClaim(db, item.claimId));
    const patch = parseBody(itemPatch, req.body);
    const set: Partial<typeof claimItems.$inferInsert> = {};
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.quantity !== undefined) set.quantity = patch.quantity;
    if (patch.unitPrice !== undefined) set.unitPriceCents = toCents(patch.unitPrice);
    let updated = item;
    if (Object.keys(set).length > 0) {
      [updated] = await db.update(claimItems).set(set).where(eq(claimItems.id, item.id)).returning();
    }
    res.json(itemView(updated));
  });

  router.delete("/:id", async (req, res) => {
    const who = requireCaller(req);
    const item = await findItem(db, req.params.id);
    assertCanChangeItems(who, await findClaim(db, item.claimId));
    await db.delete(claimItems).where(eq(claimItems.id, item.id));
    res.status(204).end();
  });

  return router;
}
