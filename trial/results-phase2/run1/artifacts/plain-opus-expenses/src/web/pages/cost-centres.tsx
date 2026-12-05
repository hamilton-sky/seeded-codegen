import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { costCentreCreateSchema } from "../../shared/cost-centres.ts";
import type { CostCentre } from "../../shared/cost-centres.ts";
import { ExpenseTable } from "../components/expense-table.tsx";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DetailList,
  Field,
  Input,
  Loading,
  Page,
  PageHeader,
  Table,
  Td,
  Th,
  Tr,
} from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { keys, useCentreExpenses, useCostCentre, useCostCentres } from "../lib/queries.ts";
import { Link, navigate } from "../lib/router.tsx";
import { cn, fieldErrors, numberFromText, show } from "../lib/utils.ts";

function Usage({ centre }: { centre: CostCentre }) {
  const pct = centre.budget > 0 ? Math.min(100, (centre.approvedTotal / centre.budget) * 100) : centre.approvedTotal > 0 ? 100 : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full bg-primary transition-[width] duration-500", pct >= 90 && "bg-destructive")}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{Math.round(pct)}%</span>
    </div>
  );
}

export function CostCentreListPage() {
  const q = useCostCentres();
  return (
    <Page>
      <PageHeader title="Cost centres" description="Yearly budgets and what approved and paid expenses already use.">
        <Button data-testid="cost-centres-new" onClick={() => navigate("/ui/cost-centres/new")}>
          New
        </Button>
      </PageHeader>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Alert data-testid="cost-centres-alert">{q.error.message}</Alert>
      ) : q.data.length === 0 ? (
        <Card data-testid="cost-centres-empty" className="p-10 text-center text-sm text-muted-foreground">
          No cost centres yet. Finance can add the first one.
        </Card>
      ) : (
        <div data-testid="cost-centres-table">
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th className="text-right">Budget</Th>
                <Th className="text-right">Approved total</Th>
                <Th>Budget used</Th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((c) => (
                <Tr key={c.id} data-testid={`cost-centres-row-${c.id}`}>
                  <Td className="font-medium">
                    <Link href={`/ui/cost-centres/${c.id}`} className="font-mono hover:underline">
                      {c.code}
                    </Link>
                  </Td>
                  <Td>{c.name}</Td>
                  <Td className="text-right tabular-nums">{show(c.budget)}</Td>
                  <Td className="text-right tabular-nums">{show(c.approvedTotal)}</Td>
                  <Td>
                    <Usage centre={c} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Page>
  );
}

export function CostCentreDetailPage({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useCostCentre(id);
  const children = useCentreExpenses(id);
  const centres = useCostCentres();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () => api<void>(`/cost-centres/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.costCentre(id) });
      void qc.invalidateQueries({ queryKey: keys.costCentres });
      navigate("/ui/cost-centres");
    },
    onError: (e) => {
      setConfirming(false);
      setError(e.message);
    },
  });

  return (
    <Page>
      {q.isPending ? (
        <Loading rows={5} />
      ) : q.isError ? (
        <Alert data-testid="cost-centres-alert">{q.error.message}</Alert>
      ) : (
        <>
          <PageHeader title={`${q.data.code} · ${q.data.name}`} description={<Usage centre={q.data} />}>
            <Button variant="outline" data-testid="cost-centres-edit" onClick={() => navigate(`/ui/cost-centres/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid="cost-centres-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </PageHeader>
          {error ? (
            <Alert data-testid="cost-centres-alert" className="mb-4">
              {error}
            </Alert>
          ) : null}
          <DetailList
            testId="cost-centres-detail"
            items={[
              { label: "Id", value: q.data.id },
              { label: "Code", value: q.data.code },
              { label: "Name", value: q.data.name },
              { label: "Budget", value: show(q.data.budget) },
              { label: "Approved total", value: show(q.data.approvedTotal) },
            ]}
          />
          <h2 className="mt-8 mb-3 text-lg font-semibold">Expenses</h2>
          {children.isPending ? (
            <Loading rows={2} />
          ) : children.isError ? (
            <Alert>{children.error.message}</Alert>
          ) : children.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No expenses are charged to this cost centre yet.</p>
          ) : (
            <ExpenseTable rows={children.data} centres={centres.data} hideCostCentre />
          )}
          <ConfirmDialog
            open={confirming}
            title="Delete this cost centre?"
            description="A cost centre that has expenses cannot be removed."
            confirmTestId="cost-centres-confirm-delete"
            pending={remove.isPending}
            onConfirm={() => remove.mutate()}
            onCancel={() => setConfirming(false)}
          />
        </>
      )}
    </Page>
  );
}

type Values = { code: string; name: string; budget: string };

function CostCentreForm({ initial, centre }: { initial: Values; centre?: CostCentre }) {
  const qc = useQueryClient();
  const [values, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: unknown) =>
      centre
        ? api<CostCentre>(`/cost-centres/${encodeURIComponent(centre.id)}`, { method: "PATCH", body })
        : api<CostCentre>("/cost-centres", { method: "POST", body }),
    onSuccess: (saved) => {
      qc.setQueryData(keys.costCentre(saved.id), saved);
      void qc.invalidateQueries({ queryKey: keys.costCentreList });
      navigate(`/ui/cost-centres/${saved.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const input = { code: values.code.trim(), name: values.name, budget: numberFromText(values.budget) };
    const parsed = costCentreCreateSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  const field = (name: keyof Values, label: string, hint?: string) => {
    const id = `cost-centres-field-${name}`;
    return (
      <Field id={id} label={label} error={errors[name]} hint={hint}>
        <Input
          id={id}
          data-testid={id}
          type="text"
          value={values[name]}
          aria-invalid={errors[name] ? true : undefined}
          aria-describedby={errors[name] ? `${id}-error` : undefined}
          onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
        />
      </Field>
    );
  };

  return (
    <Card className="max-w-xl p-6">
      <form noValidate onSubmit={onSubmit} className="grid gap-5">
        {formError ? <Alert data-testid="cost-centres-form-error">{formError}</Alert> : null}
        {field("code", "Code", "Two capital letters, a dash and three digits, like CC-104")}
        {field("name", "Name")}
        {field("budget", "Budget", "Yearly budget in euros, 0 to 1,000,000")}
        <div className="flex gap-2">
          <Button type="submit" data-testid="cost-centres-submit" disabled={save.isPending}>
            {centre ? "Save" : "Create"}
          </Button>
          <Button variant="ghost" onClick={() => navigate(centre ? `/ui/cost-centres/${centre.id}` : "/ui/cost-centres")}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function CostCentreNewPage() {
  return (
    <Page>
      <PageHeader title="New cost centre" description="Only finance sets up cost centres." />
      <CostCentreForm initial={{ code: "", name: "", budget: "" }} />
    </Page>
  );
}

export function CostCentreEditPage({ id }: { id: string }) {
  const q = useCostCentre(id);
  return (
    <Page>
      <PageHeader title="Edit cost centre" />
      {q.isPending ? (
        <Loading rows={3} />
      ) : q.isError ? (
        <Alert data-testid="cost-centres-alert">{q.error.message}</Alert>
      ) : (
        <CostCentreForm
          centre={q.data}
          initial={{ code: q.data.code, name: q.data.name, budget: String(q.data.budget) }}
        />
      )}
    </Page>
  );
}
