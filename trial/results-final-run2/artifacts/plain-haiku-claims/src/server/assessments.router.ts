import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { and, asc, eq } from 'drizzle-orm';
import { assessments } from '../db/schema.ts';
import { AssessmentInput } from '../shared/assessment.ts';
import { requireActor, requireRole } from './auth.ts';
import type { AppDeps } from './deps.ts';
import { HttpError, parseBody, queryText } from './errors.ts';
import { loadAssessment, loadClaim } from './load.ts';
import { assessmentView } from './views.ts';

export function assessmentsRouter({ db }: AppDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const recommendation = queryText(req.query.recommendation);
    const claimId = queryText(req.query.claimId);
    const rows = await db
      .select()
      .from(assessments)
      .where(
        and(
          recommendation ? eq(assessments.recommendation, recommendation) : undefined,
          claimId ? eq(assessments.claimId, claimId) : undefined,
        ),
      )
      .orderBy(asc(assessments.seq));
    res.json(rows.map(assessmentView));
  });

  router.post('/', async (req, res) => {
    const actor = requireActor(req);
    const input = parseBody(AssessmentInput, req.body);
    const claim = await loadClaim(db, input.claimId).catch(() => {
      throw new HttpError(400, `No claim with id ${input.claimId}`);
    });
    requireRole(actor, ['adjuster'], 'Only adjusters write assessments');
    if (claim.status !== 'in-review') {
      throw new HttpError(409, 'Assessments are written only while a claim is under review');
    }
    const [row] = await db
      .insert(assessments)
      .values({
        id: randomUUID(),
        claimId: claim.id,
        recommendation: input.recommendation,
        amount: input.amount,
        note: input.note || null,
        adjusterId: actor.id,
      })
      .returning();
    res.status(201).json(assessmentView(row));
  });

  router.get('/:id', async (req, res) => {
    res.json(assessmentView(await loadAssessment(db, req.params.id)));
  });

  router.delete('/:id', async (req, res) => {
    const actor = requireActor(req);
    const assessment = await loadAssessment(db, req.params.id);
    if (assessment.adjusterId !== actor.id && actor.role !== 'manager') {
      throw new HttpError(403, 'Only the adjuster who wrote this assessment or a manager can take it back');
    }
    const claim = await loadClaim(db, assessment.claimId);
    if (claim.status !== 'in-review') {
      throw new HttpError(409, 'Assessments can be taken back only while a claim is under review');
    }
    await db.delete(assessments).where(eq(assessments.id, assessment.id));
    res.status(204).end();
  });

  return router;
}
