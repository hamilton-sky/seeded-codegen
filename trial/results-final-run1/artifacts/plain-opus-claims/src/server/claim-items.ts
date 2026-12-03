import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claimItems } from "../db/schema.ts";
import { claimItemCreateSchema, claimItemUpdateSchema, itemAmount } from "../shared/claim-items.ts";
import type { Claim } from "../shared/claims.ts";
import { badRequest, conflict, notFound, parseBody, requireCaller, routeId } from "./http.ts";
import { assertOwner } from "./claims.ts";
import { findClaim, itemsOf } from "./queries.ts";

function assertDraft(claim: Claim): void {
  if (claim.status !== "draft") {
    throw conflict(`The claim is ${claim.status}: its items are frozen once it has been sent in`);
  }
}

export function claimItemsRouter(db: Db): Router {
  const r = Router();

  async function loadItem(id: string) {
    const [item] = await itemsOf(db, eq(claimItems.id, id));
    if (!item) throw notFound("Claim item not found");
    return item;
  }

  r.get("/", async (req, res) => {
    const claimId = typeof req.query.claimId === "string" ? req.query.claimId : undefined;
    res.json(await itemsOf(db, claimId !== undefined ? eq(claimItems.claimId, claimId) : undefined));
  });

  r.post("/", async (req, res) => {
    const caller = requireCaller(req, "add an item");
    const input = parseBody(claimItemCreateSchema, req.body);
    const claim = await findClaim(db, input.claimId);
    if (!claim) throw badRequest("Unknown claim");
    assertOwner(caller, claim, "add items to it");
    assertDraft(claim);
    const id = randomUUID();
    await db.insert(claimItems).values({
      id,
      claimId: claim.id,
      description: input.description,
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      amount: itemAmount(input.quantity, input.unitPrice),
      addedBy: caller.userId,
    });
    res.status(201).json(await loadItem(id));
  });

  r.get("/:id", async (req, res) => {
    res.json(await loadItem(routeId(req)));
  });

  r.patch("/:id", async (req, res) => {
    const caller = requireCaller(req, "change an item");
    const item = await loadItem(routeId(req));
    const claim = (await findClaim(db, item.claimId))!;
    assertOwner(caller, claim, "change its items");
    const input = parseBody(claimItemUpdateSchema, req.body);
    assertDraft(claim);
    const quantity = input.quantity ?? item.quantity;
    const unitPrice = input.unitPrice ?? item.unitPrice;
    await db
      .update(claimItems)
      .set({
        description: input.description ?? item.description,
        quantity,
        unitPrice,
        amount: itemAmount(quantity, unitPrice),
      })
      .where(eq(claimItems.id, item.id));
    res.json(await loadItem(item.id));
  });

  r.delete("/:id", async (req, res) => {
    const caller = requireCaller(req, "remove an item");
    const item = await loadItem(routeId(req));
    const claim = (await findClaim(db, item.claimId))!;
    assertOwner(caller, claim, "remove its items");
    assertDraft(claim);
    await db.delete(claimItems).where(eq(claimItems.id, item.id));
    res.status(204).end();
  });

  return r;
}
