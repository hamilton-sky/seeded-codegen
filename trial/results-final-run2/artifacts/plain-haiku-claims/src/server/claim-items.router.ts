import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { asc, eq } from 'drizzle-orm';
import { claimItems, claims } from '../db/schema.ts';
import { ClaimItemInput, ClaimItemPatch } from '../shared/claim-item.ts';
import { requireActor } from './auth.ts';
import type { AppDeps } from './deps.ts';
import { HttpError, parseBody, queryText } from './errors.ts';
import { loadClaim, loadItem } from './load.ts';
import { itemView, round2 } from './views.ts';

export function claimItemsRouter({ db }: AppDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const claimId = queryText(req.query.claimId);
    const rows = await db
      .select()
      .from(claimItems)
      .where(claimId ? eq(claimItems.claimId, claimId) : undefined)
      .orderBy(asc(claimItems.seq));
    res.json(rows.map(itemView));
  });

  router.post('/', async (req, res) => {
    const actor = requireActor(req);
    const input = parseBody(ClaimItemInput, req.body);
    const claim = await loadClaim(db, input.claimId).catch(() => {
      throw new HttpError(400, `No claim with id ${input.claimId}`);
    });
    if (claim.claimantId !== actor.id) throw new HttpError(403, 'Only the claimant can add items to this claim');
    if (claim.status !== 'draft') throw new HttpError(409, 'Items are frozen once a claim has been sent in');
    const [row] = await db
      .insert(claimItems)
      .values({
        id: randomUUID(),
        claimId: claim.id,
        description: input.description,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        amount: round2(input.quantity * input.unitPrice),
        addedBy: actor.id,
      })
      .returning();
    res.status(201).json(itemView(row));
  });

  router.get('/:id', async (req, res) => {
    res.json(itemView(await loadItem(db, req.params.id)));
  });

  router.patch('/:id', async (req, res) => {
    const actor = requireActor(req);
    const item = await loadItem(db, req.params.id);
    const claim = await loadClaim(db, item.claimId);
    if (claim.claimantId !== actor.id) throw new HttpError(403, 'Only the claimant can change this item');
    const input = parseBody(ClaimItemPatch, req.body);
    if (claim.status !== 'draft') throw new HttpError(409, 'Items are frozen once a claim has been sent in');
    const description = input.description ?? item.description;
    const quantity = input.quantity ?? item.quantity;
    const unitPrice = input.unitPrice ?? item.unitPrice;
    const [row] = await db
      .update(claimItems)
      .set({ description, quantity, unitPrice, amount: round2(quantity * unitPrice) })
      .where(eq(claimItems.id, item.id))
      .returning();
    res.json(itemView(row));
  });

  router.delete('/:id', async (req, res) => {
    const actor = requireActor(req);
    const item = await loadItem(db, req.params.id);
    const claim = await loadClaim(db, item.claimId);
    if (claim.claimantId !== actor.id) throw new HttpError(403, 'Only the claimant can remove this item');
    if (claim.status !== 'draft') throw new HttpError(409, 'Items are frozen once a claim has been sent in');
    await db.delete(claimItems).where(eq(claimItems.id, item.id));
    res.status(204).end();
  });

  return router;
}
