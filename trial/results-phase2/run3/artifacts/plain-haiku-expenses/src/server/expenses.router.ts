import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { and, asc, count, desc, eq, gte, lt, lte, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { expenses } from '../db/schema.ts';
import {
  EXPENSE_ACTIONS,
  EXPENSE_CATEGORIES,
  EXPENSE_STATUSES,
  RECEIPT_REQUIRED_OVER_CENTS,
  expenseCreate,
  expenseUpdate,
  type ExpenseAction,
  type ExpenseStatus,
} from '../shared/expense.ts';
import { isRealDay, toCents } from '../shared/money.ts';
import type { Expense } from '../shared/models.ts';
import {
  badRequest,
  caller,
  conflict,
  forbidden,
  notFound,
  parseBody,
  requireUser,
  unauthorized,
  type Query,
  type Role,
} from './http.ts';
import { presentExpense } from './present.ts';
import { approvedCentsOf, findCentre, findExpense, findFile } from './queries.ts';

export interface ExpensePage {
  items: Expense[];
  total: number;
}

function queryValue(q: Query, key: string): string | undefined {
  const value = q[key];
  return value === undefined || value === '' ? undefined : value;
}

function queryNumber(q: Query, key: string): number | undefined {
  const value = queryValue(q, key);
  if (value === undefined) return undefined;
  if (!/^-?\d+(\.\d+)?$/.test(value)) throw badRequest(`${key} must be a number`);
  return Number(value);
}

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return (values as readonly string[]).includes(value);
}

/** The filter query parameters as SQL conditions. */
function filterConditions(q: Query): SQL[] {
  const conditions: SQL[] = [];
  const status = queryValue(q, 'status');
  if (status !== undefined) {
    if (!isOneOf(EXPENSE_STATUSES, status)) throw badRequest(`status must be one of ${EXPENSE_STATUSES.join(', ')}`);
    conditions.push(eq(expenses.status, status));
  }
  const category = queryValue(q, 'category');
  if (category !== undefined) {
    if (!isOneOf(EXPENSE_CATEGORIES, category)) throw badRequest(`category must be one of ${EXPENSE_CATEGORIES.join(', ')}`);
    conditions.push(eq(expenses.category, category));
  }
  const centre = queryValue(q, 'costCentreId');
  if (centre !== undefined) conditions.push(eq(expenses.costCentreId, centre));
  const claimant = queryValue(q, 'claimantId');
  if (claimant !== undefined) conditions.push(eq(expenses.claimantId, claimant));

  const amountGte = queryNumber(q, 'amount.gte');
  if (amountGte !== undefined) conditions.push(gte(expenses.amountCents, toCents(amountGte)));
  const amountLte = queryNumber(q, 'amount.lte');
  if (amountLte !== undefined) conditions.push(lte(expenses.amountCents, toCents(amountLte)));

  for (const key of ['spentOn.gte', 'spentOn.lt'] as const) {
    const day = queryValue(q, key);
    if (day === undefined) continue;
    if (!isRealDay(day)) throw badRequest(`${key} must be a day like 2026-03-14`);
    conditions.push(key === 'spentOn.gte' ? gte(expenses.spentOn, day) : lt(expenses.spentOn, day));
  }
  return conditions;
}

/** GET /expenses: one page of the filtered expenses, newest first. */
export async function listExpenses(db: Db, q: Query): Promise<ExpensePage> {
  const limit = queryNumber(q, 'limit') ?? 20;
  const offset = queryNumber(q, 'offset') ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw badRequest('limit must be a whole number from 1 to 1000');
  if (!Number.isInteger(offset) || offset < 0) throw badRequest('offset must be a whole number, 0 or more');

  const where = and(...filterConditions(q));
  const rows = await db
    .select()
    .from(expenses)
    .where(where)
    .orderBy(desc(expenses.spentOn), asc(expenses.id))
    .limit(limit)
    .offset(offset);
  const [{ value }] = await db.select({ value: count() }).from(expenses).where(where);
  return { items: rows.map(presentExpense), total: Number(value) };
}

async function checkReferences(db: Db, centreId: string | undefined, receiptId: string | null | undefined): Promise<void> {
  if (centreId !== undefined && !(await findCentre(db, centreId))) {
    throw badRequest('costCentreId: unknown cost centre');
  }
  if (receiptId && !(await findFile(db, receiptId))) {
    throw badRequest('receipt: unknown receipt');
  }
}

interface Move {
  from: readonly ExpenseStatus[];
  to: ExpenseStatus;
  who: 'owner' | Role;
}

const MOVES: Record<ExpenseAction, Move> = {
  submit: { from: ['draft'], to: 'submitted', who: 'owner' },
  approve: { from: ['submitted'], to: 'approved', who: 'manager' },
  reject: { from: ['submitted'], to: 'rejected', who: 'manager' },
  reopen: { from: ['rejected'], to: 'draft', who: 'owner' },
  pay: { from: ['approved'], to: 'paid', who: 'finance' },
};

export function expenseRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await listExpenses(db, req.query as Query));
  });

  router.get('/:id', async (req, res) => {
    const row = await findExpense(db, req.params.id);
    if (!row) throw notFound('no such expense');
    res.json(presentExpense(row));
  });

  router.post('/', async (req, res) => {
    const userId = requireUser(req);
    const input = parseBody(expenseCreate, req.body);
    await checkReferences(db, input.costCentreId, input.receipt);
    const [row] = await db
      .insert(expenses)
      .values({
        id: randomUUID(),
        costCentreId: input.costCentreId,
        description: input.description,
        category: input.category,
        amountCents: toCents(input.amount),
        spentOn: input.spentOn,
        notes: input.notes ?? null,
        receiptId: input.receipt ?? null,
        status: 'draft',
        claimantId: userId,
        approvedBy: null,
      })
      .returning();
    res.status(201).json(presentExpense(row));
  });

  router.patch('/:id', async (req, res) => {
    const userId = requireUser(req);
    const row = await findExpense(db, req.params.id);
    if (!row) throw notFound('no such expense');
    if (row.claimantId !== userId) throw forbidden('only the owner may change this expense');
    const input = parseBody(expenseUpdate, req.body);
    await checkReferences(db, input.costCentreId, input.receipt);
    if (row.status !== 'draft') throw conflict('only a draft expense can be changed');

    const values: Partial<typeof expenses.$inferInsert> = {};
    if (input.costCentreId !== undefined) values.costCentreId = input.costCentreId;
    if (input.description !== undefined) values.description = input.description;
    if (input.category !== undefined) values.category = input.category;
    if (input.amount !== undefined) values.amountCents = toCents(input.amount);
    if (input.spentOn !== undefined) values.spentOn = input.spentOn;
    if (input.notes !== undefined) values.notes = input.notes;
    if (input.receipt !== undefined) values.receiptId = input.receipt;
    if (Object.keys(values).length === 0) {
      res.json(presentExpense(row));
      return;
    }
    const [updated] = await db.update(expenses).set(values).where(eq(expenses.id, row.id)).returning();
    res.json(presentExpense(updated));
  });

  router.delete('/:id', async (req, res) => {
    const userId = requireUser(req);
    const row = await findExpense(db, req.params.id);
    if (!row) throw notFound('no such expense');
    if (row.claimantId !== userId) throw forbidden('only the owner may delete this expense');
    if (row.status !== 'draft') throw conflict('only a draft expense can be deleted');
    await db.delete(expenses).where(eq(expenses.id, row.id));
    res.status(204).end();
  });

  router.post('/:id/:action', async (req, res) => {
    const action = req.params.action;
    if (!isOneOf(EXPENSE_ACTIONS, action)) throw notFound('no such action');
    const userId = requireUser(req);
    const row = await findExpense(db, req.params.id);
    if (!row) throw notFound('no such expense');

    const rule = MOVES[action];
    const { role } = caller(req);
    if (rule.who === 'owner') {
      if (row.claimantId !== userId) throw forbidden(`only the owner can ${action} this expense`);
    } else if (role !== rule.who) {
      throw forbidden(`only ${rule.who} can ${action} expenses`);
    }
    if ((action === 'approve' || action === 'reject') && row.claimantId === userId) {
      throw forbidden('you cannot approve or reject your own expense');
    }
    if (!rule.from.includes(row.status as ExpenseStatus)) {
      throw conflict(`cannot ${action} an expense that is ${row.status}`);
    }
    if (action === 'submit' && row.amountCents > RECEIPT_REQUIRED_OVER_CENTS && !row.receiptId) {
      throw conflict('an expense over 25 euros needs a receipt before it is sent in');
    }
    if (action === 'approve') {
      const centre = await findCentre(db, row.costCentreId);
      const used = await approvedCentsOf(db, row.costCentreId);
      if (centre && used + row.amountCents > centre.budgetCents) {
        throw conflict('approving this would take the cost centre over its budget');
      }
    }

    const values: Partial<typeof expenses.$inferInsert> = { status: rule.to };
    if (action === 'approve') values.approvedBy = userId;
    const [updated] = await db.update(expenses).set(values).where(eq(expenses.id, row.id)).returning();
    res.json(presentExpense(updated));
  });

  return router;
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** GET /expenses.csv: managers and finance only. Approved expenses unless a status is given. */
export function expenseCsvHandler(db: Db) {
  return async (req: Request, res: Response): Promise<void> => {
    const { id, role } = caller(req);
    if (!id) throw unauthorized('sign in: send an x-user-id header');
    if (role !== 'manager' && role !== 'finance') throw forbidden('only managers and finance can download expenses');

    const q = req.query as Query;
    const conditions = filterConditions(q);
    if (queryValue(q, 'status') === undefined) conditions.push(eq(expenses.status, 'approved'));
    const rows = await db
      .select()
      .from(expenses)
      .where(and(...conditions))
      .orderBy(asc(expenses.spentOn), asc(expenses.id));

    const header = ['id', 'costCentreId', 'description', 'category', 'amount', 'spentOn', 'notes', 'receiptId', 'status', 'claimantId', 'approvedBy'];
    const lines = rows.map((r) =>
      [
        r.id,
        r.costCentreId,
        r.description,
        r.category,
        (r.amountCents / 100).toFixed(2),
        r.spentOn,
        r.notes ?? '',
        r.receiptId ?? '',
        r.status,
        r.claimantId,
        r.approvedBy ?? '',
      ]
        .map((cell) => csvCell(String(cell)))
        .join(','),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="expenses.csv"');
    res.send([header.join(','), ...lines].join('\r\n') + '\r\n');
  };
}
