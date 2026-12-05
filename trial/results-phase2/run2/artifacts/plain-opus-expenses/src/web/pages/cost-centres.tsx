import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { costCentreCreateSchema, type CostCentre } from "../../shared/cost-centres.ts";
import type { Expense } from "../../shared/expenses.ts";
import { parseNumberInput } from "../../shared/money.ts";
import { Link, api, errorMessage, formatNumber, navigate } from "../lib/core.tsx";
import { check, invalidProps, type FieldErrors } from "../lib/forms.ts";
import { Field } from "../components/shell.tsx";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DetailList,
  FadeIn,
  Input,
  LoadingBlock,
  PageHeader,
  Table,
  buttonVariants,
  tdClass,
  thClass,
  trClass,
} from "../components/ui.tsx";
import { ExpenseTable } from "./expenses.tsx";

const P = "cost-centres";

export const costCentresQuery = { queryKey: [P], queryFn: () => api<CostCentre[]>("GET", `/${P}`) };

function UsageBar({ used, budget }: { used: number; budget: number }) {
  const pct = budget > 0 ? Math.min(100, (used / budget) * 100) : used > 0 ? 100 : 0;
  const tone = pct >= 90 ? "bg-destructive" : pct >= 70 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <motion.div
        className={`h-full ${tone}`}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      />
    </div>
  );
}

export function CostCentreList() {
  const q = useQuery(costCentresQuery);
  return (
    <FadeIn>
      <PageHeader
        title="Cost centres"
        subtitle="Every expense is charged to one of these. Budgets are yearly, in euros."
        actions={
          <Link to={`/${P}/new`} data-testid={`${P}-new`} className={buttonVariants()}>
            New
          </Link>
        }
      />
      {q.isPending ? (
        <LoadingBlock />
      ) : q.isError ? (
        <Alert data-testid={`${P}-alert`}>{errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <Card data-testid={`${P}-empty`} className="p-10 text-center text-sm text-muted-foreground">
          No cost centres yet. Finance sets them up with <strong>New</strong>.
        </Card>
      ) : (
        <Table data-testid={`${P}-table`}>
          <thead>
            <tr>
              <th className={thClass}>Code</th>
              <th className={thClass}>Name</th>
              <th className={thClass}>Budget</th>
              <th className={thClass}>Approved total</th>
              <th className={thClass}>
                <span className="sr-only">Usage</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((c) => (
              <tr key={c.id} data-testid={`${P}-row-${c.id}`} className={trClass}>
                <td className={tdClass}>
                  <Link to={`/${P}/${c.id}`} className="font-mono font-medium underline-offset-4 hover:underline">
                    {c.code}
                  </Link>
                </td>
                <td className={tdClass}>{c.name}</td>
                <td className={`${tdClass} tabular-nums`}>{formatNumber(c.budget)}</td>
                <td className={`${tdClass} tabular-nums`}>{formatNumber(c.approvedTotal)}</td>
                <td className={`${tdClass} w-40`}>
                  <UsageBar used={c.approvedTotal} budget={c.budget} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </FadeIn>
  );
}

export function CostCentreDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [P, id], queryFn: () => api<CostCentre>("GET", `/${P}/${id}`), retry: false });
  const ex = useQuery({
    queryKey: [P, id, "expenses"],
    queryFn: () => api<Expense[]>("GET", `/${P}/${id}/expenses`),
    retry: false,
  });
  const [confirm, setConfirm] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${id}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: [P, id] });
      qc.invalidateQueries({ queryKey: [P] });
      navigate(`/${P}`);
    },
    onError: (e) => {
      setConfirm(false);
      setAlert(errorMessage(e));
    },
  });

  if (q.isPending) return <LoadingBlock rows={5} />;
  if (q.isError) return <Alert data-testid={`${P}-alert`}>{errorMessage(q.error)}</Alert>;
  const c = q.data;
  return (
    <FadeIn className="space-y-6">
      <PageHeader
        title={`${c.code} · ${c.name}`}
        subtitle={
          <Link to={`/${P}`} className="hover:underline">
            ← All cost centres
          </Link>
        }
        actions={
          <>
            <Link to={`/${P}/${id}/edit`} data-testid={`${P}-edit`} className={buttonVariants({ variant: "outline" })}>
              Edit
            </Link>
            <Button variant="destructive" data-testid={`${P}-delete`} onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      {alert && <Alert data-testid={`${P}-alert`}>{alert}</Alert>}
      <DetailList
        testId={`${P}-detail`}
        items={[
          { label: "Id", value: c.id },
          { label: "Code", value: c.code },
          { label: "Name", value: c.name },
          { label: "Budget", value: formatNumber(c.budget) },
          { label: "Approved total", value: formatNumber(c.approvedTotal) },
        ]}
      />
      <Card className="space-y-2 p-5">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Budget used</span>
          <span className="tabular-nums">
            {c.budget > 0 ? Math.round((c.approvedTotal / c.budget) * 100) : 0}% · {formatNumber(Math.round((c.budget - c.approvedTotal) * 100) / 100)} € left
          </span>
        </div>
        <UsageBar used={c.approvedTotal} budget={c.budget} />
      </Card>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Expenses</h2>
        {ex.isPending ? (
          <LoadingBlock rows={2} />
        ) : ex.isError ? (
          <Alert data-testid="expenses-alert">{errorMessage(ex.error)}</Alert>
        ) : ex.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing has been charged to this cost centre yet.</p>
        ) : (
          <ExpenseTable rows={ex.data} hideCostCentre />
        )}
      </section>
      <ConfirmDialog
        open={confirm}
        title={`Delete ${c.code}?`}
        body="This removes the cost centre for good. A cost centre with expenses cannot be removed."
        confirmLabel="Delete"
        confirmTestId={`${P}-confirm-delete`}
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </FadeIn>
  );
}

export function CostCentreForm({ id }: { id?: string }) {
  const editing = Boolean(id);
  const q = useQuery({
    queryKey: [P, id],
    queryFn: () => api<CostCentre>("GET", `/${P}/${id}`),
    enabled: editing,
    retry: false,
  });
  if (editing && q.isPending) return <LoadingBlock rows={4} />;
  if (editing && q.isError) return <Alert data-testid={`${P}-alert`}>{errorMessage(q.error)}</Alert>;
  return <CostCentreFormInner id={id} initial={q.data} />;
}

function CostCentreFormInner({ id, initial }: { id?: string; initial?: CostCentre }) {
  const qc = useQueryClient();
  const [code, setCode] = useState(initial?.code ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [budget, setBudget] = useState(initial ? formatNumber(initial.budget) : "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api<CostCentre>("PATCH", `/${P}/${id}`, body) : api<CostCentre>("POST", `/${P}`, body)),
    onSuccess: (row) => {
      qc.setQueryData([P, row.id], row);
      qc.invalidateQueries({ queryKey: [P] });
      navigate(`/${P}/${row.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const r = check(costCentreCreateSchema, { code: code.trim(), name, budget: parseNumberInput(budget) });
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    save.mutate(r.data);
  }

  const f = (k: string) => `${P}-field-${k}`;
  return (
    <FadeIn className="mx-auto max-w-xl">
      <PageHeader
        title={id ? "Edit cost centre" : "New cost centre"}
        subtitle={
          <Link to={id ? `/${P}/${id}` : `/${P}`} className="hover:underline">
            ← Back
          </Link>
        }
      />
      <Card className="p-6">
        <form noValidate onSubmit={submit} className="space-y-5">
          {formError && (
            <Alert data-testid={`${P}-form-error`} className="text-sm">
              {formError}
            </Alert>
          )}
          <Field id={f("code")} label="Code" error={errors.code} hint="Two capital letters, a dash and three digits, like CC-104.">
            <Input
              id={f("code")}
              data-testid={f("code")}
              type="text"
              value={code}
              placeholder="CC-104"
              onChange={(e) => setCode(e.target.value)}
              {...invalidProps(f("code"), errors.code)}
            />
          </Field>
          <Field id={f("name")} label="Name" error={errors.name}>
            <Input
              id={f("name")}
              data-testid={f("name")}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              {...invalidProps(f("name"), errors.name)}
            />
          </Field>
          <Field id={f("budget")} label="Budget" error={errors.budget} hint="Yearly budget in euros, 0 to 1,000,000.">
            <Input
              id={f("budget")}
              data-testid={f("budget")}
              type="text"
              inputMode="decimal"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              {...invalidProps(f("budget"), errors.budget)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Link to={id ? `/${P}/${id}` : `/${P}`} className={buttonVariants({ variant: "ghost" })}>
              Cancel
            </Link>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Card>
    </FadeIn>
  );
}
