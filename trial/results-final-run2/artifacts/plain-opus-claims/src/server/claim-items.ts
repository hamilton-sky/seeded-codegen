import { randomUUID } from "node:crypto";
import express from "express";
import type { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claimItems } from "../db/schema.ts";
import { roundMoney } from "../shared/common.ts";
import { claimItemCreateSchema, claimItemPatchSchema } from "../shared/claim-items.ts";
import type { Caller } from "./http.ts";
import { badRequest, conflict, forbidden, notFound, parseBody, queryValue, requireCaller } from "./http.ts";
import type { ClaimRow } from "./views.ts";
import { claimItemView, findClaim } from "./views.ts";

function assertMayChangeItems(caller: Caller, claim: ClaimRow) {
  if (caller.userId !== claim.claimantId) {
    throw forbidden("Only the person who opened the claim may change its items");
  }
  if (claim.status !== "draft") {
    throw conflict(`The claim is ${claim.status}: its items are frozen once it has been sent in`);
  }
}

export function claimItemsRouter(db: Db): Router {
  const router = express.Router();

  async function load(id: string) {
    const rows = await db.select().from(claimItems).where(eq(claimItems.id, id));
    const row = rows[0];
    if (!row) throw notFound(`No claim item with id ${id}`);
    return row;
  }

  router.get("/", async (req, res) => {
    const claimId = queryValue(req.query.claimId);
    const rows = await db
      .select()
      .from(claimItems)
      .where(claimId ? eq(claimItems.claimId, claimId) : undefined)
      .orderBy(asc(claimItems.createdAt), asc(claimItems.id));
    res.json(rows.map(claimItemView));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const input = parseBody(claimItemCreateSchema, req.body);
    const claim = await findClaim(db, input.claimId);
    if (!claim) throw badRequest(`claimId: no claim with id ${input.claimId}`);
    assertMayChangeItems(caller, claim);
    const id = randomUUID();
    await db.insert(claimItems).values({
      id,
      claimId: claim.id,
      description: input.description,
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      amount: roundMoney(input.quantity * input.unitPrice),
      addedBy: caller.userId,
    });
    res.status(201).json(claimItemView(await load(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(claimItemView(await load(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const item = await load(req.params.id);
    const input = parseBody(claimItemPatchSchema, req.body);
    const claim = await findClaim(db, item.claimId);
    if (!claim) throw notFound(`No claim with id ${item.claimId}`);
    assertMayChangeItems(caller, claim);
    const description = input.description ?? item.description;
    const quantity = input.quantity ?? item.quantity;
    const unitPrice = input.unitPrice ?? item.unitPrice;
    await db
      .update(claimItems)
      .set({ description, quantity, unitPrice, amount: roundMoney(quantity * unitPrice) })
      .where(eq(claimItems.id, item.id));
    res.json(claimItemView(await load(item.id)));
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const item = await load(req.params.id);
    const claim = await findClaim(db, item.claimId);
    if (claim) assertMayChangeItems(caller, claim);
    await db.delete(claimItems).where(eq(claimItems.id, item.id));
    res.status(204).end();
  });

  return router;
}
