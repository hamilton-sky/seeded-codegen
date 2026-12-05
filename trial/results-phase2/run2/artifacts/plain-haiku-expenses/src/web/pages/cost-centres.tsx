import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { costCentreInput, type CostCentreInput } from '../../shared/cost-centre.ts';
import type { CostCentre, Expense } from '../../shared/types.ts';
import { ExpenseTable } from './expenses.tsx';
import { api, messageOf } from '../lib/api.ts';
import { createDraftStore, type Draft } from '../lib/drafts.ts';
import { navigate, Link } from '../lib/router.tsx';
import { numberFromText, showNumber } from '../lib/format.ts';
import { Alert, Button, ConfirmDialog, Field, Input, PageHeader, Card, Skeleton } from '../components/ui.tsx';

const useCentreDraft = createDraftStore();

function DefinitionList({ testId, rows }: { testId: string; rows: [string, ReactNode][] }) {
  return (
    <Card className="p-4">
      <dl data-testid={testId} className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-medium text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function CostCentreListPage() {
  const query = useQuery({
    queryKey: ['cost-centres'],
    queryFn: () => api<CostCentre[]>('GET', '/cost-centres'),
  });

  let body: ReactNode;
  if (query.isPending) {
    body = <Skeleton className="h-40" data-testid="cost-centres-loading" />;
  } else if (query.isError) {
    body = <Alert data-testid="cost-centres-alert">{messageOf(query.error)}</Alert>;
  } else if (query.data.length === 0) {
    body = (
      <Card className="p-8 text-center text-sm text-muted-foreground" data-testid="cost-centres-empty">
        No cost centres yet.
      </Card>
    );
  } else {
    body = (
      <Card className="overflow-x-auto">
        <table data-testid="cost-centres-table" className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="p-3 font-medium">Code</th>
              <th className="p-3 font-medium">Name</th>
              <th className="p-3 font-medium">Budget</th>
              <th className="p-3 font-medium">Approved total</th>
            </tr>
          </thead>
          <tbody>
            {query.data.map((row) => (
              <tr key={row.id} data-testid={`cost-centres-row-${row.id}`} className="border-b border-border last:border-0">
                <td className="p-3">
                  <Link to={`/ui/cost-centres/${row.id}`} className="font-medium text-primary hover:underline">
                    {row.code}
                  </Link>
                </td>
                <td className="p-3">{row.name}</td>
                <td className="p-3">{showNumber(row.budget)}</td>
                <td className="p-3">{showNumber(row.approvedTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    );
  }

  return (
    <section className="space-y-4" aria-busy={query.isPending || undefined}>
      <PageHeader
        title="Cost centres"
        actions={
          <Button data-testid="cost-centres-new" onClick={() => navigate('/ui/cost-centres/new')}>
            New
          </Button>
        }
      />
      {body}
    </section>
  );
}

export function CostCentreDetailPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['cost-centre', id],
    queryFn: () => api<CostCentre>('GET', `/cost-centres/${id}`),
  });
  const children = useQuery({
    queryKey: ['cost-centre-expenses', id],
    queryFn: () => api<Expense[]>('GET', `/cost-centres/${id}/expenses`),
    enabled: query.isSuccess,
  });

  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `/cost-centres/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cost-centres'] });
      navigate('/ui/cost-centres');
    },
    onError: (error) => {
      setConfirmOpen(false);
      setActionError(messageOf(error));
    },
  });

  const busy = query.isPending || (query.isSuccess && children.isPending);

  return (
    <section className="space-y-6" aria-busy={busy || undefined}>
      <PageHeader title={query.data ? query.data.code : 'Cost centre'} />

      {query.isPending && <Skeleton className="h-40" />}
      {query.isError && <Alert data-testid="cost-centres-alert">{messageOf(query.error)}</Alert>}

      {query.data && (
        <>
          <DefinitionList
            testId="cost-centres-detail"
            rows={[
              ['Id', query.data.id],
              ['Code', query.data.code],
              ['Name', query.data.name],
              ['Budget', showNumber(query.data.budget)],
              ['Approved total', showNumber(query.data.approvedTotal)],
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" data-testid="cost-centres-edit" onClick={() => navigate(`/ui/cost-centres/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid="cost-centres-delete" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
          {actionError && <Alert data-testid="cost-centres-alert">{actionError}</Alert>}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Expenses</h2>
            {children.isError && <Alert>{messageOf(children.error)}</Alert>}
            {children.data && <ExpenseTable expenses={children.data} showCentre={false} emptyTestId="expenses-empty" tableTestId="expenses-table" />}
          </section>
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Delete this cost centre?"
        description="A cost centre that has expenses cannot be removed."
        confirmLabel="Delete"
        confirmTestId="cost-centres-confirm-delete"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}

function toDraft(centre: CostCentre): Draft {
  return { code: centre.code, name: centre.name, budget: String(centre.budget) };
}

/** Turns the form's text into the JSON the API takes; field problems are reported per field. */
function payloadFrom(values: Draft): { ok: true; payload: CostCentreInput } | { ok: false; errors: Record<string, string> } {
  const parsed = costCentreInput.safeParse({
    code: values.code ?? '',
    name: values.name ?? '',
    budget: numberFromText(values.budget ?? ''),
  });
  if (parsed.success) return { ok: true, payload: parsed.data };
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

export function CostCentreFormPage({ id }: { id?: string }) {
  const mode = id ? 'edit' : 'new';
  const queryClient = useQueryClient();
  const draft = useCentreDraft();
  const seeded = useRef(false);
  const existing = useQuery({
    queryKey: ['cost-centre', id],
    queryFn: () => api<CostCentre>('GET', `/cost-centres/${id}`),
    enabled: mode === 'edit',
  });

  useEffect(() => {
    if (mode === 'new') draft.replace({ code: '', name: '', budget: '' });
  }, [mode]);

  useEffect(() => {
    if (mode === 'edit' && existing.data && !seeded.current) {
      seeded.current = true;
      draft.replace(toDraft(existing.data));
    }
  }, [mode, existing.data]);

  const save = useMutation({
    mutationFn: (payload: CostCentreInput) =>
      mode === 'new' ? api<CostCentre>('POST', '/cost-centres', payload) : api<CostCentre>('PATCH', `/cost-centres/${id}`, payload),
    onSuccess: (row) => {
      queryClient.setQueryData(['cost-centre', row.id], row);
      void queryClient.invalidateQueries({ queryKey: ['cost-centres'] });
      navigate(`/ui/cost-centres/${row.id}`);
    },
    onError: (error) => useCentreDraft.getState().setFormError(messageOf(error)),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const state = useCentreDraft.getState();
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
  const prefix = 'cost-centres-field';
  const busy = mode === 'edit' && (existing.isPending || !ready);

  return (
    <section className="space-y-6" aria-busy={busy || undefined}>
      <PageHeader title={mode === 'new' ? 'New cost centre' : 'Edit cost centre'} />
      {mode === 'edit' && existing.isError && <Alert data-testid="cost-centres-alert">{messageOf(existing.error)}</Alert>}
      {busy && !existing.isError && <Skeleton className="h-64" />}
      {ready && (!(mode === 'edit') || existing.data) && (
        <form onSubmit={onSubmit} noValidate className="max-w-xl space-y-4">
          <Field id={`${prefix}-code`} label="Code" error={errors.code}>
            <Input
              id={`${prefix}-code`}
              data-testid={`${prefix}-code`}
              value={values.code ?? ''}
              aria-invalid={errors.code ? true : undefined}
              onChange={(event) => draft.setField('code', event.target.value)}
              placeholder="CC-104"
            />
          </Field>
          <Field id={`${prefix}-name`} label="Name" error={errors.name}>
            <Input
              id={`${prefix}-name`}
              data-testid={`${prefix}-name`}
              value={values.name ?? ''}
              aria-invalid={errors.name ? true : undefined}
              onChange={(event) => draft.setField('name', event.target.value)}
            />
          </Field>
          <Field id={`${prefix}-budget`} label="Budget" error={errors.budget}>
            <Input
              id={`${prefix}-budget`}
              data-testid={`${prefix}-budget`}
              type="text"
              inputMode="decimal"
              value={values.budget ?? ''}
              aria-invalid={errors.budget ? true : undefined}
              onChange={(event) => draft.setField('budget', event.target.value)}
              placeholder="Euros, e.g. 50000"
            />
          </Field>
          {formError && <Alert data-testid="cost-centres-form-error">{formError}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" data-testid="cost-centres-submit" disabled={save.isPending}>
              {mode === 'new' ? 'Create' : 'Save'}
            </Button>
            <Button variant="outline" onClick={() => navigate(mode === 'new' ? '/ui/cost-centres' : `/ui/cost-centres/${id}`)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
