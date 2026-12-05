import { isOpen, type Move, type Status } from '../shared/types.ts';
import { HttpError, type Caller } from './http.ts';

export interface MoveSubject {
  status: Status;
  reportedBy: string;
  assigneeId: string | null;
}

export interface MovePlan {
  status: Status;
  assigneeId?: string | null;
  closedAt?: Date | null;
}

// The steps a technician takes once they hold a work order. "take" and "cancel" are handled separately.
const STEPS: Record<'release' | 'start' | 'hold' | 'resume' | 'finish', { from: Status; to: Status }> = {
  release: { from: 'assigned', to: 'reported' },
  start: { from: 'assigned', to: 'in-progress' },
  hold: { from: 'in-progress', to: 'on-hold' },
  resume: { from: 'on-hold', to: 'in-progress' },
  finish: { from: 'in-progress', to: 'done' },
};

// Decides whether a move may happen, and what it changes. Throws 403 when the caller may not, 409 when the state refuses.
export function planMove(wo: MoveSubject, caller: Caller, move: Move, now: Date): MovePlan {
  if (move === 'cancel') {
    const allowed = caller.role === 'supervisor' || (caller.id === wo.reportedBy && wo.assigneeId === null);
    if (!allowed) throw new HttpError(403, 'only a supervisor, or the reporter before anyone takes it, may cancel');
    if (!isOpen(wo.status)) throw new HttpError(409, `the work order is already ${wo.status}`);
    return { status: 'cancelled' };
  }

  if (caller.role !== 'technician') throw new HttpError(403, 'only a technician may do this');

  if (move === 'take') {
    if (wo.status !== 'reported') throw new HttpError(409, `cannot take a work order that is ${wo.status}`);
    return { status: 'assigned', assigneeId: caller.id };
  }

  const step = STEPS[move];
  if (wo.assigneeId !== caller.id) throw new HttpError(403, 'only the technician who holds this work order may do this');
  if (wo.status !== step.from) throw new HttpError(409, `cannot ${move} a work order that is ${wo.status}`);

  const plan: MovePlan = { status: step.to };
  if (move === 'release') plan.assigneeId = null;
  if (move === 'finish') plan.closedAt = now;
  return plan;
}
