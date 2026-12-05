import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiFetch, failure, identityHeaders, uploadFile } from '../api';
import { Alert, Busy, Button, ConfirmDialog, Empty, Field, Input, PageHeader, Select, Textarea } from '../components/ui';
import { useCostCentres, useExpense, useExpenses, useInvalidateAll } from '../data';
import { addDays, errorMessage, fieldErrors, invalid, STATUS_LABEL, withParams } from '../lib/format';
import { Link, navigate, useLocation } from '../router';
import {
  EMPTY_FILTERS,
  FILTER_KEYS,
  draftFromParams,
  useExpenseFilters,
  type FilterKey,
} from '../stores/expense-filters';
import {
  EXPENSE_ACTIONS,
  EXPENSE_CATEGORIES,
  EXPENSE_STATUSES,
  expenseCreate,
  type ExpenseAction,
  type ExpenseStatus,
} from '../../shared/expense.ts';
import type { CostCentre, Expense } from '../../shared/models.ts';

const PAGE_SIZE = 20;
const BOARD_LIMIT = 1000;

const ACTION_LABEL: Record<ExpenseAction, string> = {
  submit: 'Submit',
  approve: 'Approve',
  reject: 'Reject',
  reopen: 'Reopen',
  pay: 'Pay',
};

/** The moves a card in each column may make. */
const TRANSITIONS: Record<ExpenseStatus, ExpenseAction[]> = {
  draft: ['submit'],
  submitted: ['approve', 'reject'],
  approved: ['pay'],
  rejected: ['reopen'],
  paid: [],
};

const FILTERS: { key: FilterKey; id: string; label: string }[] = [
  { key: 'status', id: 'expenses-filter-status', label: 'Status' },
  { key: 'category', id: 'expenses-filter-category', label: 'Category' },
  { key: 'costCentreId', id: 'expenses-filter-costCentreId', label: 'Cost centre' },
  { key: 'claimantId', id: 'expenses-filter-claimantId', label: 'Claimant id' },
  { key: 'amount.gte', id: 'expenses-filter-amount-min', label: 'Amount from' },
  { key: 'amount.lte', id: 'expenses-filter-amount-max', label: 'Amount to' },
  { key: 'spentOn.gte', id: 'expenses-filter-spentOn-min', label: 'Spent on from' },
  { key: 'spentOn.lte', id: 'expenses-filter-spentOn-max', label: 'Spent on to' },
];

/**
 * The API query for the URL's filters. A cost centre may be typed as its code;
 * "to" dates are inclusive, so they become the API's exclusive spentOn.lt.
 */
function buildQuery(params: URLSearchParams, centres: CostCentre[], paging?: { limit: number; offset: number }): string {
  const out = new URLSearchParams();
  for (const key of ['status', 'category', 'claimantId', 'amount.gte', 'amount.lte', 'spentOn.gte'] as const) {
    const value = params.get(key);
    if (value) out.set(key, value);
  }
  const centre = params.get('costCentreId')?.trim();
  if (centre) out.set('costCentreId', centres.find((c) => c.code === centre)?.id ?? centre);
  const until = params.get('spentOn.lte');
  if (until) out.set('spentOn.lt', addDays(until, 1));
  if (paging) {
    out.set('limit', String(paging.limit));
    out.set('offset', String(paging.offset));
  }
  return out.toString();
}

export function ExpenseTable({
  items,
  centreCodes,
  showCentre = true,
}: {
  items: Expense[];
  centreCodes: Map<string, string>;
  showCentre?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table data-testid="expenses-table" className="w-full text-left text-sm">
        <thead className="bg-muted/50 text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Description</th>
            <th className="px-3 py-2 font-medium">Category</th>
            <th className="px-3 py-2 font-medium">Amount</th>
            <th className="px-3 py-2 font-medium">Spent on</th>
            <th className="px-3 py-2 font-medium">Status</th>
            {showCentre && <th className="px-3 py-2 font-medium">Cost centre</th>}
            <th className="px-3 py-2 font-medium">Claimant id</th>
            <th className="px-3 py-2 font-medium">Approved by</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id} data-testid={`expenses-row-${e.id}`} className="border-t border-border">
              <td className="px-3 py-2">
                <Link to={`/ui/expenses/${e.id}`} className="font-medium hover:underline">
                  {e.description}
                </Link>
              </td>
              <td className="px-3 py-2">{e.category}</td>
              <td className="px-3 py-2">{e.amount}</td>
              <td className="px-3 py-2">{e.spentOn}</td>
              <td className="px-3 py-2">{e.status}</td>
              {showCentre && <td className="px-3 py-2">{centreCodes.get(e.costCentreId) ?? ''}</td>}
              <td className="px-3 py-2">{e.claimantId}</td>
              <td className="px-3 py-2">{e.approvedBy ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExpenseFilters({ params }: { params: URLSearchParams }) {
  const draft = useExpenseFilters((s) => s.draft);
  const setField = useExpenseFilters((s) => s.setField);
  const replace = useExpenseFilters((s) => s.replace);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const changes: Record<string, string | null> = { page: null };
    for (const key of FILTER_KEYS) changes[key] = draft[key].trim() || null;
    navigate(withParams('/ui/expenses', params, changes));
  }

  function clear() {
    const changes: Record<string, string | null> = { page: null };
    for (const key of FILTER_KEYS) changes[key] = null;
    replace(EMPTY_FILTERS);
    navigate(withParams('/ui/expenses', params, changes));
  }

  return (
    <form role="search" onSubmit={apply} className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-4">
      {FILTERS.map((f) => (
        <Field key={f.key} id={f.id} label={f.label}>
          <Input id={f.id} data-testid={f.id} value={draft[f.key]} onChange={(e) => setField(f.key, e.target.value)} />
        </Field>
      ))}
      <div className="flex items-end gap-2 sm:col-span-4">
        <Button type="submit">Apply</Button>
        <Button variant="outline" data-testid="expenses-clear-filters" onClick={clear}>
          Clear
        </Button>
      </div>
    </form>
  );
}

function ExpenseBoard({ items }: { items: Expense[] }) {
  const invalidate = useInvalidateAll();
  const [error, setError] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ExpenseAction }) =>
      apiFetch<Expense>('POST', `/expenses/${id}/${action}`),
    onSuccess: () => {
      setError(null);
      invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <div className="space-y-3">
      {error && <Alert testId="expenses-alert">{error}</Alert>}
      <section data-testid="expenses-board" className="grid gap-3 md:grid-cols-5">
        {EXPENSE_STATUSES.map((status) => {
          const column = items.filter((e) => e.status === status);
          return (
            <div key={status} className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <h2 className="flex items-center justify-between text-sm font-semibold">
                {STATUS_LABEL[status]}
                <span className="text-muted-foreground">{column.length}</span>
              </h2>
              {column.map((e) => (
                <motion.div
                  key={e.id}
                  data-testid={`expenses-card-${e.id}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.15 }}
                  className="space-y-2 rounded-md border border-border bg-card p-3 text-sm"
                >
                  <Link to={`/ui/expenses/${e.id}`} className="font-medium hover:underline">
                    {e.description}
                  </Link>
                  <div className="text-muted-foreground">
                    {e.amount} · {e.category} · {e.spentOn}
                  </div>
                  {TRANSITIONS[status].length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {TRANSITIONS[status].map((action) => (
                        <Button
                          key={action}
                          size="sm"
                          variant="outline"
                          data-testid={`expenses-move-${e.id}-${action}`}
                          disabled={move.isPending}
                          onClick={() => move.mutate({ id: e.id, action })}
                        >
                          {ACTION_LABEL[action]}
                        </Button>
                      ))}
                    </div>
                  )}
                </motion.div>
              ))}
            </div>
          );
        })}
      </section>
    </div>
  );
}

export function ExpensesList() {
  const { search } = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const replaceDraft = useExpenseFilters((s) => s.replace);
  useEffect(() => {
    replaceDraft(draftFromParams(params));
  }, [params, replaceDraft]);

  const centres = useCostCentres();
  const centreList = centres.data ?? [];
  const codes = new Map(centreList.map((c) => [c.id, c.code]));
  const board = params.get('view') === 'board';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '', 10) || 1);
  const qs = board
    ? buildQuery(params, centreList, { limit: BOARD_LIMIT, offset: 0 })
    : buildQuery(params, centreList, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const list = useExpenses(qs);
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const [exportError, setExportError] = useState<string | null>(null);

  async function exportCsv() {
    setExportError(null);
    try {
      const csvQs = buildQuery(params, centreList);
      const res = await fetch(`/expenses.csv${csvQs ? `?${csvQs}` : ''}`, { headers: identityHeaders() });
      if (!res.ok) throw await failure(res);
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'expenses.csv';
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(errorMessage(error));
    }
  }

  return (
    <section className="space-y-5">
      <PageHeader title="Expenses">
        <Button variant="outline" data-testid="expenses-export" onClick={() => void exportCsv()}>
          Export CSV
        </Button>
        <Button
          variant="outline"
          onClick={() => navigate(withParams('/ui/expenses', params, { view: board ? null : 'board', page: null }))}
        >
          {board ? 'Table view' : 'Board view'}
        </Button>
        <Button data-testid="expenses-new" onClick={() => navigate('/ui/expenses/new')}>
          New
        </Button>
      </PageHeader>

      <ExpenseFilters params={params} />

      {exportError && <Alert testId="expenses-alert">{exportError}</Alert>}
      {list.isPending ? (
        <Busy />
      ) : list.isError ? (
        <Alert testId="expenses-alert">{errorMessage(list.error)}</Alert>
      ) : board ? (
        <ExpenseBoard items={items} />
      ) : items.length === 0 ? (
        <Empty testId="expenses-empty">No expenses match these filters.</Empty>
      ) : (
        <>
          <ExpenseTable items={items} centreCodes={codes} />
          <nav data-testid="expenses-pagination" aria-label="Pagination" className="flex items-center justify-end gap-3 text-sm">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => navigate(withParams('/ui/expenses', params, { page: String(page - 1) }))}
            >
              Previous
            </Button>
            <span className="pf-pagination-status">Page {page}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={page * PAGE_SIZE >= total}
              onClick={() => navigate(withParams('/ui/expenses', params, { page: String(page + 1) }))}
            >
              Next
            </Button>
          </nav>
        </>
      )}
    </section>
  );
}

export function ExpenseForm({ id }: { id?: string }) {
  const existing = useExpense(id);
  if (id !== undefined && existing.isPending) return <Busy />;
  if (id !== undefined && existing.isError) return <Alert testId="expenses-alert">{errorMessage(existing.error)}</Alert>;
  return <ExpenseFormBody key={existing.data?.id ?? 'new'} existing={existing.data} />;
}

function ExpenseFormBody({ existing }: { existing?: Expense }) {
  const centres = useCostCentres();
  const invalidate = useInvalidateAll();
  const [costCentreId, setCostCentreId] = useState(existing?.costCentreId ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [category, setCategory] = useState(existing?.category ?? '');
  const [amount, setAmount] = useState(existing ? String(existing.amount) : '');
  const [spentOn, setSpentOn] = useState(existing?.spentOn ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [receipt, setReceipt] = useState<string | null>(existing?.receipt ?? null);
  const [receiptName, setReceiptName] = useState('Attached receipt');
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      existing
        ? apiFetch<Expense>('PATCH', `/expenses/${existing.id}`, body)
        : apiFetch<Expense>('POST', '/expenses', body),
    onSuccess: (row) => {
      invalidate();
      navigate(`/ui/expenses/${row.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  async function onReceipt(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadFile(file);
      setReceipt(uploaded.id);
      setReceiptName(uploaded.name);
      setErrors((prev) => ({ ...prev, receipt: '' }));
    } catch (e) {
      setErrors((prev) => ({ ...prev, receipt: errorMessage(e) }));
    } finally {
      setUploading(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = expenseCreate.safeParse({
      costCentreId,
      description,
      category: category === '' ? undefined : category,
      amount: amount.trim() === '' ? undefined : Number(amount),
      spentOn,
      notes: notes.trim() === '' ? null : notes,
      receipt,
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <section className="max-w-2xl space-y-5">
      <PageHeader title={existing ? 'Edit expense' : 'New expense'} />
      {formError && <Alert testId="expenses-form-error">{formError}</Alert>}
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field id="expenses-field-costCentreId" label="Cost centre" error={errors.costCentreId}>
          <Select
            id="expenses-field-costCentreId"
            data-testid="expenses-field-costCentreId"
            value={costCentreId}
            aria-invalid={invalid(errors.costCentreId)}
            onChange={(e) => setCostCentreId(e.target.value)}
          >
            <option value=""></option>
            {(centres.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="expenses-field-description" label="Description" error={errors.description}>
          <Input
            id="expenses-field-description"
            data-testid="expenses-field-description"
            value={description}
            aria-invalid={invalid(errors.description)}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field id="expenses-field-category" label="Category" error={errors.category}>
          <Select
            id="expenses-field-category"
            data-testid="expenses-field-category"
            value={category}
            aria-invalid={invalid(errors.category)}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value=""></option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="expenses-field-amount" label="Amount" error={errors.amount}>
          <Input
            id="expenses-field-amount"
            data-testid="expenses-field-amount"
            type="text"
            inputMode="decimal"
            value={amount}
            aria-invalid={invalid(errors.amount)}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field id="expenses-field-spentOn" label="Spent on" error={errors.spentOn}>
          <Input
            id="expenses-field-spentOn"
            data-testid="expenses-field-spentOn"
            type="text"
            placeholder="YYYY-MM-DD"
            value={spentOn}
            aria-invalid={invalid(errors.spentOn)}
            onChange={(e) => setSpentOn(e.target.value)}
          />
        </Field>
        <Field id="expenses-field-notes" label="Notes" error={errors.notes} className="sm:col-span-2">
          <Textarea
            id="expenses-field-notes"
            data-testid="expenses-field-notes"
            value={notes}
            aria-invalid={invalid(errors.notes)}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <Field id="expenses-field-receipt" label="Receipt" error={errors.receipt} className="sm:col-span-2">
          <Input
            id="expenses-field-receipt"
            data-testid="expenses-field-receipt"
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => void onReceipt(e.target.files?.[0])}
          />
          {uploading && <span aria-busy="true" className="text-sm text-muted-foreground">Uploading…</span>}
          {receipt && (
            <a
              data-testid="expenses-field-receipt-current"
              href={`/files/${receipt}`}
              target="_blank"
              rel="noreferrer"
              className="text-sm underline"
            >
              {receiptName}
            </a>
          )}
        </Field>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" data-testid="expenses-submit" disabled={save.isPending || uploading}>
            {existing ? 'Save' : 'Create'}
          </Button>
          <Button variant="outline" onClick={() => navigate(existing ? `/ui/expenses/${existing.id}` : '/ui/expenses')}>
            Cancel
          </Button>
        </div>
      </form>
    </section>
  );
}

export function ExpenseDetail({ id }: { id: string }) {
  const q = useExpense(id);
  const centres = useCostCentres();
  const invalidate = useInvalidateAll();
  const queries = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const move = useMutation({
    mutationFn: (action: ExpenseAction) => apiFetch<Expense>('POST', `/expenses/${id}/${action}`),
    onSuccess: (row) => {
      setActionError(null);
      queries.setQueryData(['expenses', 'one', id], row);
      invalidate();
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => apiFetch<void>('DELETE', `/expenses/${id}`),
    onSuccess: () => {
      invalidate();
      navigate('/ui/expenses');
    },
    onError: (e) => {
      setDialogOpen(false);
      setActionError(errorMessage(e));
    },
  });

  if (q.isError) return <Alert testId="expenses-alert">{errorMessage(q.error)}</Alert>;
  const e = q.data;
  if (!e) return <Busy />;
  const centreCode = centres.data?.find((c) => c.id === e.costCentreId)?.code ?? e.costCentreId;

  return (
    <section className="space-y-6">
      <PageHeader title={e.description}>
        <Button variant="outline" data-testid="expenses-edit" onClick={() => navigate(`/ui/expenses/${id}/edit`)}>
          Edit
        </Button>
        <Button variant="destructive" data-testid="expenses-delete" onClick={() => setDialogOpen(true)}>
          Delete
        </Button>
      </PageHeader>

      {actionError && <Alert testId="expenses-alert">{actionError}</Alert>}

      <dl
        data-testid="expenses-detail"
        className="grid max-w-2xl grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-lg border border-border bg-card p-5 text-sm"
      >
        <dt className="text-muted-foreground">Id</dt>
        <dd>{e.id}</dd>
        <dt className="text-muted-foreground">Cost centre</dt>
        <dd>{centreCode}</dd>
        <dt className="text-muted-foreground">Description</dt>
        <dd>{e.description}</dd>
        <dt className="text-muted-foreground">Category</dt>
        <dd>{e.category}</dd>
        <dt className="text-muted-foreground">Amount</dt>
        <dd>{e.amount}</dd>
        <dt className="text-muted-foreground">Spent on</dt>
        <dd>{e.spentOn}</dd>
        <dt className="text-muted-foreground">Notes</dt>
        <dd>{e.notes ?? ''}</dd>
        <dt className="text-muted-foreground">Receipt</dt>
        <dd>{e.receipt ? <a href={`/files/${e.receipt}`} target="_blank" rel="noreferrer" className="underline">Open receipt</a> : ''}</dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd>{e.status}</dd>
        <dt className="text-muted-foreground">Claimant id</dt>
        <dd>{e.claimantId}</dd>
        <dt className="text-muted-foreground">Approved by</dt>
        <dd>{e.approvedBy ?? ''}</dd>
      </dl>

      <div className="flex flex-wrap gap-2">
        {EXPENSE_ACTIONS.map((action) => (
          <Button
            key={action}
            variant="outline"
            data-testid={`expenses-action-${action}`}
            disabled={move.isPending}
            onClick={() => move.mutate(action)}
          >
            {ACTION_LABEL[action]}
          </Button>
        ))}
      </div>

      <ConfirmDialog
        open={dialogOpen}
        title="Delete this expense?"
        confirmTestId="expenses-confirm-delete"
        onConfirm={() => remove.mutate()}
        onClose={() => setDialogOpen(false)}
      />
    </section>
  );
}
