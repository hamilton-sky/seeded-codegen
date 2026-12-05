import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import express from 'express';
import { and, asc, count, desc, eq, gte, lt, lte, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { costCentres, expenses, files } from '../db/schema.ts';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_MOVES,
  EXPENSE_STATUSES,
  RECEIPT_REQUIRED_ABOVE_EUROS,
  isReceiptType,
  expenseInput,
  expensePatch,
  type ExpenseCategory,
  type ExpenseMove,
  type ExpenseStatus,
} from '../shared/expense.ts';
import { centsToEuros, eurosToCents } from '../shared/money.ts';
import {
  HttpError,
  forbid,
  parseBody,
  queryDay,
  queryEnum,
  queryInt,
  queryNumber,
  queryText,
  requireCaller,
  requireRole,
  type Caller,
} from './http.ts';
import { serialized } from './lock.ts';
import { approvedCentsOf, serializeExpense, type ExpenseRow } from './records.ts';

interface ExpenseFilters {
  status?: ExpenseStatus;
  category?: ExpenseCategory;
  costCentreId?: string;
  claimantId?: string;
  amountGte?: number;
  amountLte?: number;
  spentOnGte?: string;
  spentOnLt?: string;
}

function parseFilters(req: Request): ExpenseFilters {
  return {
    status: queryEnum(req, 'status', EXPENSE_STATUSES),
    category: queryEnum(req, 'category', EXPENSE_CATEGORIES),
    costCentreId: queryText(req, 'costCentreId'),
    claimantId: queryText(req, 'claimantId'),
    amountGte: queryNumber(req, 'amount.gte'),
    amountLte: queryNumber(req, 'amount.lte'),
    spentOnGte: queryDay(req, 'spentOn.gte'),
    spentOnLt: queryDay(req, 'spentOn.lt'),
  };
}

function filterWhere(filters: ExpenseFilters): SQL | undefined {
  const conditions: SQL[] = [];
  if (filters.status) conditions.push(eq(expenses.status, filters.status));
  if (filters.category) conditions.push(eq(expenses.category, filters.category));
  if (filters.costCentreId) conditions.push(eq(expenses.costCentreId, filters.costCentreId));
  if (filters.claimantId) conditions.push(eq(expenses.claimantId, filters.claimantId));
  if (filters.amountGte !== undefined) conditions.push(gte(expenses.amountCents, eurosToCents(filters.amountGte)));
  if (filters.amountLte !== undefined) conditions.push(lte(expenses.amountCents, eurosToCents(filters.amountLte)));
  if (filters.spentOnGte) conditions.push(gte(expenses.spentOn, filters.spentOnGte));
  if (filters.spentOnLt) conditions.push(lt(expenses.spentOn, filters.spentOnLt));
  return conditions.length > 0 ? and(...conditions) : undefined;
}

async function findExpense(db: Db, id: string): Promise<ExpenseRow> {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!row) throw new HttpError(404, 'No such expense');
  return row;
}

async function ensureCentre(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ id: costCentres.id }).from(costCentres).where(eq(costCentres.id, id));
  if (!row) throw new HttpError(400, 'Unknown cost centre');
}

async function ensureReceipt(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ contentType: files.contentType }).from(files).where(eq(files.id, id));
  if (!row) throw new HttpError(400, 'Unknown receipt');
  if (!isReceiptType(row.contentType)) throw new HttpError(400, 'A receipt must be an image or a PDF');
}

/** Only the owner changes an expense, and only while it is a draft. */
function ownDraft(expense: ExpenseRow, caller: Caller): void {
  if (expense.claimantId !== caller.id) throw forbid('Only the owner can change or delete this expense');
  if (expense.status !== 'draft') throw new HttpError(409, 'Only draft expenses can be changed or deleted');
}

async function setStatus(db: Db, id: string, status: ExpenseStatus, approvedBy?: string): Promise<ExpenseRow> {
  const values: Partial<typeof expenses.$inferInsert> = { status };
  if (approvedBy !== undefined) values.approvedBy = approvedBy;
  const [row] = await db.update(expenses).set(values).where(eq(expenses.id, id)).returning();
  return row;
}

function requireStatus(expense: ExpenseRow, status: ExpenseStatus, message: string): void {
  if (expense.status !== status) throw new HttpError(409, message);
}

async function runMove(db: Db, id: string, move: ExpenseMove, caller: Caller): Promise<ExpenseRow> {
  const expense = await findExpense(db, id);
  const isOwner = expense.claimantId === caller.id;

  switch (move) {
    case 'submit': {
      if (!isOwner) throw forbid('Only the owner can send this expense in');
      requireStatus(expense, 'draft', 'Only a draft can be sent in');
      if (expense.amountCents > RECEIPT_REQUIRED_ABOVE_EUROS * 100 && !expense.receiptId) {
        throw new HttpError(409, `Expenses over ${RECEIPT_REQUIRED_ABOVE_EUROS} euros need a receipt before they are sent in`);
      }
      return setStatus(db, id, 'submitted');
    }
    case 'approve': {
      requireRole(caller, 'manager');
      if (isOwner) throw forbid('You cannot approve your own expense');
      requireStatus(expense, 'submitted', 'Only a submitted expense can be approved');
      const [centre] = await db.select().from(costCentres).where(eq(costCentres.id, expense.costCentreId));
      const spent = await approvedCentsOf(db, expense.costCentreId);
      if (spent + expense.amountCents > centre.budgetCents) {
        throw new HttpError(409, 'Approving this expense would take its cost centre over budget');
      }
      return setStatus(db, id, 'approved', caller.id);
    }
    case 'reject': {
      requireRole(caller, 'manager');
      if (isOwner) throw forbid('You cannot reject your own expense');
      requireStatus(expense, 'submitted', 'Only a submitted expense can be rejected');
      return setStatus(db, id, 'rejected');
    }
    case 'reopen': {
      if (!isOwner) throw forbid('Only the owner can reopen this expense');
      requireStatus(expense, 'rejected', 'Only a rejected expense can be reopened');
      return setStatus(db, id, 'draft');
    }
    case 'pay': {
      requireRole(caller, 'finance');
      requireStatus(expense, 'approved', 'Only an approved expense can be paid');
      return setStatus(db, id, 'paid');
    }
  }
}

function isMove(value: string): value is ExpenseMove {
  return (EXPENSE_MOVES as readonly string[]).includes(value);
}

const CSV_COLUMNS = [
  'id',
  'costCentreId',
  'description',
  'category',
  'amount',
  'spentOn',
  'status',
  'claimantId',
  'approvedBy',
  'notes',
  'receipt',
];

function csvCell(value: string | null): string {
  const text = value ?? '';
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** GET /expenses.csv: the approved and other expenses matching the filters, for managers and finance. */
export function expensesCsvHandler(db: Db) {
  return async (req: Request, res: Response): Promise<void> => {
    const caller = requireCaller(req);
    if (caller.role !== 'manager' && caller.role !== 'finance') {
      throw forbid('Only managers and finance can download expenses');
    }
    const rows = await db
      .select()
      .from(expenses)
      .where(filterWhere(parseFilters(req)))
      .orderBy(asc(expenses.spentOn), asc(expenses.id));
    const lines = rows.map((row) => {
      const e = serializeExpense(row);
      return [
        e.id,
        e.costCentreId,
        e.description,
        e.category,
        centsToEuros(row.amountCents).toFixed(2),
        e.spentOn,
        e.status,
        e.claimantId,
        e.approvedBy,
        e.notes,
        e.receipt,
      ]
        .map((value) => csvCell(value === null || value === undefined ? null : String(value)))
        .join(',');
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="expenses.csv"');
    res.send(`${[CSV_COLUMNS.join(','), ...lines].join('\r\n')}\r\n`);
  };
}

export function expensesRouter(db: Db): express.Router {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const where = filterWhere(parseFilters(req));
    const limit = queryInt(req, 'limit', 20, 1, 500);
    const offset = queryInt(req, 'offset', 0, 0, Number.MAX_SAFE_INTEGER);
    const rows = await db
      .select()
      .from(expenses)
      .where(where)
      .orderBy(desc(expenses.spentOn), asc(expenses.id))
      .limit(limit)
      .offset(offset);
    const [{ n }] = await db.select({ n: count() }).from(expenses).where(where);
    res.json({ items: rows.map((row) => serializeExpense(row)), total: n });
  });

  router.post('/', async (req, res) => {
    const caller = requireCaller(req);
    const input = parseBody(expenseInput, req.body);
    const row = await serialized(async () => {
      await ensureCentre(db, input.costCentreId);
      if (input.receipt) await ensureReceipt(db, input.receipt);
      const [created] = await db
        .insert(expenses)
        .values({
          id: randomUUID(),
          costCentreId: input.costCentreId,
          description: input.description,
          category: input.category,
          amountCents: eurosToCents(input.amount),
          spentOn: input.spentOn,
          notes: input.notes ?? null,
          receiptId: input.receipt ?? null,
          status: 'draft',
          claimantId: caller.id,
          approvedBy: null,
        })
        .returning();
      return created;
    });
    res.status(201).json(serializeExpense(row));
  });

  router.get('/:id', async (req, res) => {
    res.json(serializeExpense(await findExpense(db, req.params.id)));
  });

  router.patch('/:id', async (req, res) => {
    const caller = requireCaller(req);
    const id = req.params.id;
    const row = await serialized(async () => {
      const current = await findExpense(db, id);
      ownDraft(current, caller);
      const patch = parseBody(expensePatch, req.body);
      const values: Partial<typeof expenses.$inferInsert> = {};
      if (patch.costCentreId !== undefined) {
        await ensureCentre(db, patch.costCentreId);
        values.costCentreId = patch.costCentreId;
      }
      if (patch.description !== undefined) values.description = patch.description;
      if (patch.category !== undefined) values.category = patch.category;
      if (patch.amount !== undefined) values.amountCents = eurosToCents(patch.amount);
      if (patch.spentOn !== undefined) values.spentOn = patch.spentOn;
      if (patch.notes !== undefined) values.notes = patch.notes ?? null;
      if (patch.receipt !== undefined) {
        if (patch.receipt) await ensureReceipt(db, patch.receipt);
        values.receiptId = patch.receipt ?? null;
      }
      if (Object.keys(values).length === 0) return current;
      const [updated] = await db.update(expenses).set(values).where(eq(expenses.id, id)).returning();
      return updated;
    });
    res.json(serializeExpense(row));
  });

  router.delete('/:id', async (req, res) => {
    const caller = requireCaller(req);
    const id = req.params.id;
    await serialized(async () => {
      ownDraft(await findExpense(db, id), caller);
      await db.delete(expenses).where(eq(expenses.id, id));
    });
    res.status(204).end();
  });

  router.post('/:id/:move', async (req, res) => {
    const move = req.params.move;
    if (!isMove(move)) throw new HttpError(404, 'No such route');
    const caller = requireCaller(req);
    const id = req.params.id;
    const row = await serialized(() => runMove(db, id, move, caller));
    res.json(serializeExpense(row));
  });

  return router;
}
