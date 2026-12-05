import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { apiFetch } from '../api';
import { Alert, Busy, Button, ConfirmDialog, Empty, Field, Input, PageHeader } from '../components/ui';
import { useCentreExpenses, useCostCentre, useCostCentres, useInvalidateAll } from '../data';
import { errorMessage, fieldErrors, invalid } from '../lib/format';
import { Link, navigate } from '../router';
import { costCentreCreate } from '../../shared/costCentre.ts';
import type { CostCentre } from '../../shared/models.ts';
import { ExpenseTable } from './expenses';

export function CostCentresList() {
  const centres = useCostCentres();
  const items = centres.data ?? [];

  return (
    <section className="space-y-5">
      <PageHeader title="Cost centres">
        <Button data-testid="cost-centres-new" onClick={() => navigate('/ui/cost-centres/new')}>
          New
        </Button>
      </PageHeader>

      {centres.isPending ? (
        <Busy />
      ) : centres.isError ? (
        <Alert testId="cost-centres-alert">{errorMessage(centres.error)}</Alert>
      ) : items.length === 0 ? (
        <Empty testId="cost-centres-empty">No cost centres yet.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table data-testid="cost-centres-table" className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Code</th>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Budget</th>
                <th className="px-3 py-2 font-medium">Approved total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id} data-testid={`cost-centres-row-${c.id}`} className="border-t border-border">
                  <td className="px-3 py-2">
                    <Link to={`/ui/cost-centres/${c.id}`} className="font-medium hover:underline">
                      {c.code}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{c.name}</td>
                  <td className="px-3 py-2">{c.budget}</td>
                  <td className="px-3 py-2">{c.approvedTotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function CostCentreForm({ id }: { id?: string }) {
  const existing = useCostCentre(id);
  if (id !== undefined && existing.isPending) return <Busy />;
  if (id !== undefined && existing.isError) return <Alert testId="cost-centres-alert">{errorMessage(existing.error)}</Alert>;
  return <CostCentreFormBody key={existing.data?.id ?? 'new'} existing={existing.data} />;
}

function CostCentreFormBody({ existing }: { existing?: CostCentre }) {
  const invalidate = useInvalidateAll();
  const [code, setCode] = useState(existing?.code ?? '');
  const [name, setName] = useState(existing?.name ?? '');
  const [budget, setBudget] = useState(existing ? String(existing.budget) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      existing
        ? apiFetch<CostCentre>('PATCH', `/cost-centres/${existing.id}`, body)
        : apiFetch<CostCentre>('POST', '/cost-centres', body),
    onSuccess: (row) => {
      invalidate();
      navigate(`/ui/cost-centres/${row.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = costCentreCreate.safeParse({
      code,
      name,
      budget: budget.trim() === '' ? undefined : Number(budget),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <section className="max-w-xl space-y-5">
      <PageHeader title={existing ? 'Edit cost centre' : 'New cost centre'} />
      {formError && <Alert testId="cost-centres-form-error">{formError}</Alert>}
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <Field id="cost-centres-field-code" label="Code" error={errors.code}>
          <Input
            id="cost-centres-field-code"
            data-testid="cost-centres-field-code"
            value={code}
            aria-invalid={invalid(errors.code)}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Field id="cost-centres-field-name" label="Name" error={errors.name}>
          <Input
            id="cost-centres-field-name"
            data-testid="cost-centres-field-name"
            value={name}
            aria-invalid={invalid(errors.name)}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field id="cost-centres-field-budget" label="Budget" error={errors.budget}>
          <Input
            id="cost-centres-field-budget"
            data-testid="cost-centres-field-budget"
            type="text"
            inputMode="decimal"
            value={budget}
            aria-invalid={invalid(errors.budget)}
            onChange={(e) => setBudget(e.target.value)}
          />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" data-testid="cost-centres-submit" disabled={save.isPending}>
            {existing ? 'Save' : 'Create'}
          </Button>
          <Button variant="outline" onClick={() => navigate(existing ? `/ui/cost-centres/${existing.id}` : '/ui/cost-centres')}>
            Cancel
          </Button>
        </div>
      </form>
    </section>
  );
}

function CentreExpenses({ id }: { id: string }) {
  const kids = useCentreExpenses(id);
  if (kids.isPending) return <Busy />;
  if (kids.isError) return <Alert testId="cost-centres-alert">{errorMessage(kids.error)}</Alert>;
  const items = kids.data?.items ?? [];
  if (items.length === 0) return <Empty testId="expenses-empty">No expenses in this cost centre yet.</Empty>;
  return <ExpenseTable items={items} centreCodes={new Map()} showCentre={false} />;
}

export function CostCentreDetail({ id }: { id: string }) {
  const centre = useCostCentre(id);
  const invalidate = useInvalidateAll();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => apiFetch<void>('DELETE', `/cost-centres/${id}`),
    onSuccess: () => {
      invalidate();
      navigate('/ui/cost-centres');
    },
    onError: (e) => {
      setDialogOpen(false);
      setActionError(errorMessage(e));
    },
  });

  if (centre.isError) return <Alert testId="cost-centres-alert">{errorMessage(centre.error)}</Alert>;
  const c = centre.data;
  if (!c) return <Busy />;

  return (
    <section className="space-y-6">
      <PageHeader title={c.code}>
        <Button variant="outline" data-testid="cost-centres-edit" onClick={() => navigate(`/ui/cost-centres/${id}/edit`)}>
          Edit
        </Button>
        <Button variant="destructive" data-testid="cost-centres-delete" onClick={() => setDialogOpen(true)}>
          Delete
        </Button>
      </PageHeader>

      {actionError && <Alert testId="cost-centres-alert">{actionError}</Alert>}

      <dl
        data-testid="cost-centres-detail"
        className="grid max-w-xl grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-lg border border-border bg-card p-5 text-sm"
      >
        <dt className="text-muted-foreground">Id</dt>
        <dd>{c.id}</dd>
        <dt className="text-muted-foreground">Code</dt>
        <dd>{c.code}</dd>
        <dt className="text-muted-foreground">Name</dt>
        <dd>{c.name}</dd>
        <dt className="text-muted-foreground">Budget</dt>
        <dd>{c.budget}</dd>
        <dt className="text-muted-foreground">Approved total</dt>
        <dd>{c.approvedTotal}</dd>
      </dl>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Expenses</h2>
        <CentreExpenses id={id} />
      </div>

      <ConfirmDialog
        open={dialogOpen}
        title={`Delete ${c.code}?`}
        confirmTestId="cost-centres-confirm-delete"
        onConfirm={() => remove.mutate()}
        onClose={() => setDialogOpen(false)}
      />
    </section>
  );
}
