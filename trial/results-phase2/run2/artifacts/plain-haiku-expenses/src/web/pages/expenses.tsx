import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, isIsoDay } from '../../shared/dates.ts';
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, expenseInput, type ExpenseInput, type ExpenseMove } from '../../shared/expense.ts';
import type { CostCentre, Expense, FileInfo, Page } from '../../shared/types.ts';
import { api, authHeaders, messageOf, uploadFile } from '../lib/api.ts';
import { createDraftStore, type Draft } from '../lib/drafts.ts';
import { MOVE_LABEL, MOVES_FROM, numberFromText, showNumber } from '../lib/format.ts';
import { Link, navigate, useLocation } from '../lib/router.tsx';
import { Alert, Button, Card, ConfirmDialog, Field, Input, PageHeader, Pagination, Select, Skeleton, Textarea } from '../components/ui.tsx';

const PAGE_SIZE = 20;
const BOARD_LIMIT = 200;

/** The filter controls, by the id of each: the URL carries these keys, the API takes the names on the right. */
const FILTER_KEYS = ['status', 'category', 'costCentreId', 'claimantId', 'amount-min', 'amount-max', 'spentOn-min', 'spentOn-max'];

function filtersFromSearch(search: URLSearchParams): Draft {
  const filters: Draft = {};
  for (const key of FILTER_KEYS) {
    const value = search.get(key);
    if (value) filters[key] = value;
  }
  return filters;
}

/** The API query for the filters. "To" is inclusive in the UI, so it becomes the API's exclusive spentOn.lt. */
function apiParamsFrom(filters: Draft): URLSearchParams {
  const params = new URLSearchParams();
  const put = (key: string, value: string | undefined) => {
    if (value) params.set(key, value);
  };
  put('status', filters.status);
  put('category', filters.category);
  put('costCentreId', filters.costCentreId);
  put('claimantId', filters.claimantId);
  put('amount.gte', filters['amount-min']);
  put('amount.lte', filters['amount-max']);
  put('spentOn.gte', filters['spentOn-min']);
  const to = filters['spentOn-max'];
  if (to) put('spentOn.lt', isIsoDay(to) ? addDays(to, 1) : to);
  return params;
}

function listPath(filters: Draft, view: string): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  if (view === 'board') params.set('view', 'board');
  const query = params.toString();
  return query ? `/ui/expenses?${query}` : '/ui/expenses';
}

const useFilterDraft = createDraftStore();
const useExpenseDraft = createDraftStore();

function useMoveExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: ExpenseMove }) => api<Expense>('POST', `/expenses/${id}/${action}`),
    onSuccess: (row) => {
      queryClient.setQueryData(['expense', row.id], row);
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['cost-centres'] });
      void queryClient.invalidateQueries({ queryKey: ['cost-centre-expenses'] });
    },
  });
}

function DefinitionList({ testId, rows }: { testId: string; rows: [string, ReactNode][] }) {
  return (
    <Card className="p-4">
      <dl data-testid={testId} className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-medium text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** A table of expenses. Used by the list page and by a cost centre's detail page. */
export function ExpenseTable({
  expenses,
  showCentre,
  centreCode,
  tableTestId = 'expenses-table',
  emptyTestId = 'expenses-empty',
}: {
  expenses: Expense[];
  showCentre: boolean;
  centreCode?: (id: string) => string;
  tableTestId?: string;
  emptyTestId?: string;
}) {
  if (expenses.length === 0) {
    return (
      <Card className="p-8 text-center text-sm text-muted-foreground" data-testid={emptyTestId}>
        No expenses.
      </Card>
    );
  }
  return (
    <Card className="overflow-x-auto">
      <table data-testid={tableTestId} className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th className="p-3 font-medium">Description</th>
            <th className="p-3 font-medium">Category</th>
            {showCentre && <th className="p-3 font-medium">Cost centre</th>}
            <th className="p-3 font-medium">Amount</th>
            <th className="p-3 font-medium">Spent on</th>
            <th className="p-3 font-medium">Status</th>
            <th className="p-3 font-medium">Claimant id</th>
            <th className="p-3 font-medium">Approved by</th>
            <th className="p-3 font-medium">Receipt</th>
          </tr>
        </thead>
        <tbody>
          {expenses.map((row) => (
            <tr key={row.id} data-testid={`expenses-row-${row.id}`} className="border-b border-border last:border-0">
              <td className="p-3">
                <Link to={`/ui/expenses/${row.id}`} className="font-medium text-primary hover:underline">
                  {row.description}
                </Link>
              </td>
              <td className="p-3">{row.category}</td>
              {showCentre && <td className="p-3">{centreCode ? centreCode(row.costCentreId) : row.costCentreId}</td>}
              <td className="p-3">{showNumber(row.amount)}</td>
              <td className="p-3">{row.spentOn}</td>
              <td className="p-3">{row.status}</td>
              <td className="p-3">{row.claimantId}</td>
              <td className="p-3">{row.approvedBy ?? ''}</td>
              <td className="p-3">
                {row.receipt && (
                  <a href={`/files/${row.receipt}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {row.receipt}
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function FilterForm({ view, centres, onClear }: { view: string; centres: CostCentre[]; onClear: () => void }) {
  const draft = useFilterDraft();
  const set = (key: string) => (event: { target: { value: string } }) => draft.setField(key, event.target.value);
  const value = (key: string) => draft.values[key] ?? '';

  function apply(event: FormEvent) {
    event.preventDefault();
    navigate(listPath(useFilterDraft.getState().values, view));
  }

  return (
    <form role="search" aria-label="Filters" onSubmit={apply} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field id="expenses-filter-status" label="Status">
          <Select id="expenses-filter-status" data-testid="expenses-filter-status" value={value('status')} onChange={set('status')}>
            <option value="">Any</option>
            {EXPENSE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="expenses-filter-category" label="Category">
          <Select id="expenses-filter-category" data-testid="expenses-filter-category" value={value('category')} onChange={set('category')}>
            <option value="">Any</option>
            {EXPENSE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="expenses-filter-costCentreId" label="Cost centre">
          <Select id="expenses-filter-costCentreId" data-testid="expenses-filter-costCentreId" value={value('costCentreId')} onChange={set('costCentreId')}>
            <option value="">Any</option>
            {centres.map((centre) => (
              <option key={centre.id} value={centre.id}>
                {centre.code}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="expenses-filter-claimantId" label="Claimant id">
          <Input id="expenses-filter-claimantId" data-testid="expenses-filter-claimantId" value={value('claimantId')} onChange={set('claimantId')} />
        </Field>
        <Field id="expenses-filter-amount-min" label="Amount from">
          <Input id="expenses-filter-amount-min" data-testid="expenses-filter-amount-min" inputMode="decimal" value={value('amount-min')} onChange={set('amount-min')} />
        </Field>
        <Field id="expenses-filter-amount-max" label="Amount to">
          <Input id="expenses-filter-amount-max" data-testid="expenses-filter-amount-max" inputMode="decimal" value={value('amount-max')} onChange={set('amount-max')} />
        </Field>
        <Field id="expenses-filter-spentOn-min" label="Spent on from">
          <Input id="expenses-filter-spentOn-min" data-testid="expenses-filter-spentOn-min" placeholder="YYYY-MM-DD" value={value('spentOn-min')} onChange={set('spentOn-min')} />
        </Field>
        <Field id="expenses-filter-spentOn-max" label="Spent on to">
          <Input id="expenses-filter-spentOn-max" data-testid="expenses-filter-spentOn-max" placeholder="YYYY-MM-DD" value={value('spentOn-max')} onChange={set('spentOn-max')} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit">Apply</Button>
        <Button variant="outline" data-testid="expenses-clear-filters" onClick={onClear}>
          Clear
        </Button>
      </div>
    </form>
  );
}

export function ExpenseListPage() {
  const { search } = useLocation();
  const queryClient = useQueryClient();
  const view = search.get('view') === 'board' ? 'board' : 'table';
  const page = Math.max(1, Number(search.get('page')) || 1);
  const filters = filtersFromSearch(search);
  const hasFilters = Object.keys(filters).length > 0;
  const [actionError, setActionError] = useState<string | null>(null);
  const move = useMoveExpense();

  // The filter form starts from what the URL says, each time the list opens.
  useEffect(() => {
    useFilterDraft.getState().replace(filtersFromSearch(new URLSearchParams(window.location.search)));
  }, []);

  const limit = view === 'board' ? BOARD_LIMIT : PAGE_SIZE;
  const offset = view === 'board' ? 0 : (page - 1) * PAGE_SIZE;
  const params = apiParamsFrom(filters);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  const queryString = params.toString();

  const expenses = useQuery({
    queryKey: ['expenses', queryString],
    queryFn: () => api<Page<Expense>>('GET', `/expenses?${queryString}`),
  });
  const centres = useQuery({
    queryKey: ['cost-centres'],
    queryFn: () => api<CostCentre[]>('GET', '/cost-centres'),
  });
  const centreCode = (id: string) => centres.data?.find((centre) => centre.id === id)?.code ?? id;

  const pageCount = Math.max(1, Math.ceil((expenses.data?.total ?? 0) / PAGE_SIZE));

  function clear() {
    useFilterDraft.getState().replace({});
    navigate(view === 'board' ? '/ui/expenses?view=board' : '/ui/expenses');
  }

  function viewLink(target: 'table' | 'board'): string {
    const next = new URLSearchParams(search);
    next.delete('page');
    if (target === 'board') next.set('view', 'board');
    else next.delete('view');
    const query = next.toString();
    return query ? `/ui/expenses?${query}` : '/ui/expenses';
  }

  async function exportCsv() {
    setActionError(null);
    const res = await fetch(`/expenses.csv?${apiParamsFrom(filters).toString()}`, { headers: authHeaders() });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setActionError(data.error ?? `Export failed (${res.status})`);
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'expenses.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  function runMove(id: string, action: ExpenseMove) {
    setActionError(null);
    move.mutate({ id, action }, { onError: (error) => setActionError(messageOf(error)) });
  }

  let results: ReactNode;
  if (expenses.isPending) {
    results = <Skeleton className="h-64" />;
  } else if (expenses.isError) {
    results = <Alert data-testid="expenses-alert">{messageOf(expenses.error)}</Alert>;
  } else if (view === 'board') {
    results = (
      <div data-testid="expenses-board" className="grid gap-3 md:grid-cols-5">
        {EXPENSE_STATUSES.map((status) => {
          const column = expenses.data.items.filter((row) => row.status === status);
          return (
            <div key={status} data-testid={`expenses-column-${status}`} className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <h2 className="flex items-center justify-between text-sm font-semibold">
                <span>{status}</span>
                <span className="text-muted-foreground">{column.length}</span>
              </h2>
              {column.map((row) => (
                <Card key={row.id} data-testid={`expenses-card-${row.id}`} className="card-lift space-y-2 p-3 text-sm">
                  <Link to={`/ui/expenses/${row.id}`} className="font-medium text-primary hover:underline">
                    {row.description}
                  </Link>
                  <p className="text-muted-foreground">
                    {showNumber(row.amount)} · {centreCode(row.costCentreId)}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {MOVES_FROM[status].map((action) => (
                      <Button
                        key={action}
                        size="sm"
                        variant="outline"
                        data-testid={`expenses-move-${row.id}-${action}`}
                        disabled={move.isPending}
                        onClick={() => runMove(row.id, action)}
                      >
                        {MOVE_LABEL[action]}
                      </Button>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          );
        })}
      </div>
    );
  } else if (expenses.data.total === 0) {
    results = (
      <Card className="flex flex-col items-center gap-3 p-8 text-center text-sm text-muted-foreground" data-testid="expenses-empty">
        {hasFilters ? (
          <>
            <p>No expenses match these filters.</p>
            <Button variant="outline" onClick={clear}>
              Clear filters
            </Button>
          </>
        ) : (
          <p>No expenses yet.</p>
        )}
      </Card>
    );
  } else {
    results = (
      <div className="space-y-3">
        <ExpenseTable expenses={expenses.data.items} showCentre centreCode={centreCode} />
        <Pagination testId="expenses-pagination" page={page} pageCount={pageCount} onPage={(next) => navigate(listHref(search, next))} />
      </div>
    );
  }

  return (
    <section className="space-y-5">
      <PageHeader
        title="Expenses"
        actions={
          <>
            <div role="group" aria-label="View" className="flex rounded-md border border-input p-0.5 text-sm">
              <Link
                to={viewLink('table')}
                data-testid="expenses-view-table"
                aria-current={view === 'table' ? 'page' : undefined}
                className={`rounded px-3 py-1 ${view === 'table' ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
              >
                Table
              </Link>
              <Link
                to={viewLink('board')}
                data-testid="expenses-view-board"
                aria-current={view === 'board' ? 'page' : undefined}
                className={`rounded px-3 py-1 ${view === 'board' ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
              >
                Board
              </Link>
            </div>
            <Button variant="outline" data-testid="expenses-export" onClick={() => void exportCsv()}>
              Export CSV
            </Button>
            <Button data-testid="expenses-new" onClick={() => navigate('/ui/expenses/new')}>
              New
            </Button>
          </>
        }
      />
      {actionError && <Alert data-testid="expenses-alert">{actionError}</Alert>}
      <Card className="p-4">
        <FilterForm view={view} centres={centres.data ?? []} onClear={clear} />
      </Card>
      <div aria-busy={expenses.isPending || undefined}>{results}</div>
    </section>
  );
}

function listHref(search: URLSearchParams, page: number): string {
  const next = new URLSearchParams(search);
  if (page <= 1) next.delete('page');
  else next.set('page', String(page));
  const query = next.toString();
  return query ? `/ui/expenses?${query}` : '/ui/expenses';
}

export function ExpenseDetailPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['expense', id],
    queryFn: () => api<Expense>('GET', `/expenses/${id}`),
  });
  const centres = useQuery({
    queryKey: ['cost-centres'],
    queryFn: () => api<CostCentre[]>('GET', '/cost-centres'),
  });
  const move = useMoveExpense();
  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `/expenses/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['cost-centre-expenses'] });
      navigate('/ui/expenses');
    },
    onError: (error) => {
      setConfirmOpen(false);
      setActionError(messageOf(error));
    },
  });

  const expense = query.data;
  const centreName = (centreId: string) => centres.data?.find((centre) => centre.id === centreId)?.code ?? centreId;

  return (
    <section className="space-y-6" aria-busy={query.isPending || undefined}>
      <PageHeader title={expense ? expense.description : 'Expense'} />
      {query.isPending && <Skeleton className="h-48" />}
      {query.isError && <Alert data-testid="expenses-alert">{messageOf(query.error)}</Alert>}
      {expense && (
        <>
          <DefinitionList
            testId="expenses-detail"
            rows={[
              ['Id', expense.id],
              ['Cost centre', centreName(expense.costCentreId)],
              ['Description', expense.description],
              ['Category', expense.category],
              ['Amount', showNumber(expense.amount)],
              ['Spent on', expense.spentOn],
              ['Notes', expense.notes ?? ''],
              [
                'Receipt',
                expense.receipt ? (
                  <a href={`/files/${expense.receipt}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {expense.receipt}
                  </a>
                ) : (
                  ''
                ),
              ],
              ['Status', expense.status],
              ['Claimant id', expense.claimantId],
              ['Approved by', expense.approvedBy ?? ''],
            ]}
          />
          <div className="flex flex-wrap gap-2">
            {MOVES_FROM[expense.status].map((action) => (
              <Button
                key={action}
                variant={action === 'reject' ? 'outline' : 'default'}
                data-testid={`expenses-action-${action}`}
                disabled={move.isPending}
                onClick={() => {
                  setActionError(null);
                  move.mutate({ id, action }, { onError: (error) => setActionError(messageOf(error)) });
                }}
              >
                {MOVE_LABEL[action]}
              </Button>
            ))}
            <Button variant="outline" data-testid="expenses-edit" onClick={() => navigate(`/ui/expenses/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid="expenses-delete" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
          {actionError && <Alert data-testid="expenses-alert">{actionError}</Alert>}
        </>
      )}
      {!expense && actionError && <Alert data-testid="expenses-alert">{actionError}</Alert>}
      <ConfirmDialog
        open={confirmOpen}
        title="Delete this expense?"
        description="Only a draft can be deleted."
        confirmLabel="Delete"
        confirmTestId="expenses-confirm-delete"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}

const EMPTY_EXPENSE: Draft = {
  costCentreId: '',
  description: '',
  category: '',
  amount: '',
  spentOn: '',
  notes: '',
  receipt: '',
  receiptName: '',
};

function draftFromExpense(expense: Expense): Draft {
  return {
    costCentreId: expense.costCentreId,
    description: expense.description,
    category: expense.category,
    amount: String(expense.amount),
    spentOn: expense.spentOn,
    notes: expense.notes ?? '',
    receipt: expense.receipt ?? '',
    receiptName: '',
  };
}

function payloadFrom(values: Draft): { ok: true; payload: ExpenseInput } | { ok: false; errors: Record<string, string> } {
  const parsed = expenseInput.safeParse({
    costCentreId: values.costCentreId ?? '',
    description: values.description ?? '',
    category: values.category ?? '',
    amount: numberFromText(values.amount ?? ''),
    spentOn: values.spentOn ?? '',
    notes: values.notes ? values.notes : null,
    receipt: values.receipt ? values.receipt : null,
  });
  if (parsed.success) return { ok: true, payload: parsed.data };
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

export function ExpenseFormPage({ id }: { id?: string }) {
  const mode = id ? 'edit' : 'new';
  const queryClient = useQueryClient();
  const draft = useExpenseDraft();
  const seeded = useRef(false);
  const [uploading, setUploading] = useState(false);
  const existing = useQuery({
    queryKey: ['expense', id],
    queryFn: () => api<Expense>('GET', `/expenses/${id}`),
    enabled: mode === 'edit',
  });
  const centres = useQuery({
    queryKey: ['cost-centres'],
    queryFn: () => api<CostCentre[]>('GET', '/cost-centres'),
  });

  useEffect(() => {
    if (mode === 'new') draft.replace(EMPTY_EXPENSE);
  }, [mode]);

  useEffect(() => {
    if (mode === 'edit' && existing.data && !seeded.current) {
      seeded.current = true;
      draft.replace(draftFromExpense(existing.data));
    }
  }, [mode, existing.data]);

  const save = useMutation({
    mutationFn: (payload: ExpenseInput) =>
      mode === 'new' ? api<Expense>('POST', '/expenses', payload) : api<Expense>('PATCH', `/expenses/${id}`, payload),
    onSuccess: (row) => {
      queryClient.setQueryData(['expense', row.id], row);
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['cost-centres'] });
      navigate(`/ui/expenses/${row.id}`);
    },
    onError: (error) => useExpenseDraft.getState().setFormError(messageOf(error)),
  });

  async function onFile(file: File | undefined) {
    if (!file) return;
    useExpenseDraft.getState().setFormError(null);
    setUploading(true);
    try {
      const info: FileInfo = await uploadFile(file);
      useExpenseDraft.getState().setField('receipt', info.id);
      useExpenseDraft.getState().setField('receiptName', info.name);
    } catch (error) {
      useExpenseDraft.getState().setFormError(messageOf(error));
    } finally {
      setUploading(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const state = useExpenseDraft.getState();
    const result = payloadFrom(state.values);
    if (!result.ok) {
      state.setErrors(result.errors);
      state.setFormError(null);
      return;
    }
    state.setErrors({});
    state.setFormError(null);
    save.mutate(result.payload);
  }

  const { values, errors, formError, ready } = draft;
  const prefix = 'expenses-field';
  const text = (key: string) => values[key] ?? '';
  const busy = mode === 'edit' && (existing.isPending || !ready);

  return (
    <section className="space-y-6" aria-busy={busy || undefined}>
      <PageHeader title={mode === 'new' ? 'New expense' : 'Edit expense'} />
      {mode === 'edit' && existing.isError && <Alert data-testid="expenses-alert">{messageOf(existing.error)}</Alert>}
      {busy && !existing.isError && <Skeleton className="h-64" />}
      {ready && (mode === 'new' || existing.data) && (
        <form onSubmit={onSubmit} noValidate className="max-w-2xl space-y-4">
          <Field id={`${prefix}-costCentreId`} label="Cost centre" error={errors.costCentreId}>
            <Select
              id={`${prefix}-costCentreId`}
              data-testid={`${prefix}-costCentreId`}
              value={text('costCentreId')}
              aria-invalid={errors.costCentreId ? true : undefined}
              onChange={(event) => draft.setField('costCentreId', event.target.value)}
            >
              <option value="" />
              {(centres.data ?? []).map((centre) => (
                <option key={centre.id} value={centre.id}>
                  {centre.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${prefix}-description`} label="Description" error={errors.description}>
            <Textarea
              id={`${prefix}-description`}
              data-testid={`${prefix}-description`}
              value={text('description')}
              aria-invalid={errors.description ? true : undefined}
              onChange={(event) => draft.setField('description', event.target.value)}
            />
          </Field>
          <Field id={`${prefix}-category`} label="Category" error={errors.category}>
            <Select
              id={`${prefix}-category`}
              data-testid={`${prefix}-category`}
              value={text('category')}
              aria-invalid={errors.category ? true : undefined}
              onChange={(event) => draft.setField('category', event.target.value)}
            >
              <option value="" />
              {EXPENSE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${prefix}-amount`} label="Amount" error={errors.amount}>
            <Input
              id={`${prefix}-amount`}
              data-testid={`${prefix}-amount`}
              type="text"
              inputMode="decimal"
              value={text('amount')}
              aria-invalid={errors.amount ? true : undefined}
              onChange={(event) => draft.setField('amount', event.target.value)}
              placeholder="Euros, e.g. 12.5"
            />
          </Field>
          <Field id={`${prefix}-spentOn`} label="Spent on" error={errors.spentOn}>
            <Input
              id={`${prefix}-spentOn`}
              data-testid={`${prefix}-spentOn`}
              value={text('spentOn')}
              aria-invalid={errors.spentOn ? true : undefined}
              onChange={(event) => draft.setField('spentOn', event.target.value)}
              placeholder="YYYY-MM-DD"
            />
          </Field>
          <Field id={`${prefix}-notes`} label="Notes" error={errors.notes}>
            <Textarea
              id={`${prefix}-notes`}
              data-testid={`${prefix}-notes`}
              value={text('notes')}
              aria-invalid={errors.notes ? true : undefined}
              onChange={(event) => draft.setField('notes', event.target.value)}
            />
          </Field>
          <Field id={`${prefix}-receipt`} label="Receipt">
            <Input
              id={`${prefix}-receipt`}
              data-testid={`${prefix}-receipt`}
              type="file"
              accept="image/*,application/pdf"
              className="file:mr-3 file:text-sm"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </Field>
          {uploading && <p className="text-sm text-muted-foreground">Uploading receipt…</p>}
          {text('receipt') && (
            <div data-testid={`${prefix}-receipt-current`} className="flex flex-wrap items-center gap-3 text-sm">
              <a href={`/files/${text('receipt')}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {text('receiptName') || text('receipt')}
              </a>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  draft.setField('receipt', '');
                  draft.setField('receiptName', '');
                }}
              >
                Remove receipt
              </Button>
            </div>
          )}
          {formError && <Alert data-testid="expenses-form-error">{formError}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" data-testid="expenses-submit" disabled={save.isPending || uploading}>
              {mode === 'new' ? 'Create' : 'Save'}
            </Button>
            <Button variant="outline" onClick={() => navigate(mode === 'new' ? '/ui/expenses' : `/ui/expenses/${id}`)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
