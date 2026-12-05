import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { costCentreCreateSchema } from "../../shared/costCentres.ts";
import type { CostCentre } from "../../shared/costCentres.ts";
import type { Expense } from "../../shared/expenses.ts";
import { parseNumberInput } from "../../shared/money.ts";
import { ExpensesTable } from "../components/ExpensesTable.tsx";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Loading,
  PageHeader,
  PlusIcon,
  rowClass,
  Table,
  Td,
  Th,
} from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { errorMessage, keys, useCostCentres } from "../lib/queries.ts";
import { Link, navigate } from "../lib/router.tsx";
import { cn, euro, num } from "../lib/utils.ts";

function UsageBar({ centre, className }: { centre: CostCentre; className?: string }) {
  const pct = centre.budget > 0 ? Math.min(100, (centre.approvedTotal / centre.budget) * 100) : centre.approvedTotal > 0 ? 100 : 0;
  const tone = pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
        <motion.div
          className={cn("h-full rounded-full", tone)}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{Math.round(pct)}%</span>
    </div>
  );
}

export function CostCentreList() {
  const q = useCostCentres();
  return (
    <>
      <PageHeader
        title="Cost centres"
        description="Every expense is charged to one. Finance keeps them up to date."
        actions={
          <Button data-testid="cost-centres-new" onClick={() => navigate("/ui/cost-centres/new")}>
            <PlusIcon />
            New
          </Button>
        }
      />
      {q.error ? (
        <Alert data-testid="cost-centres-alert">{errorMessage(q.error)}</Alert>
      ) : !q.data ? (
        <Loading />
      ) : q.data.length === 0 ? (
        <Card data-testid="cost-centres-empty" className="p-10 text-center">
          <p className="font-medium">No cost centres yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Finance can add the first one.</p>
        </Card>
      ) : (
        <Table data-testid="cost-centres-table">
          <thead>
            <tr>
              <Th>Code</Th>
              <Th>Name</Th>
              <Th className="text-right">Budget</Th>
              <Th className="text-right">Approved total</Th>
              <Th>Used</Th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((c) => (
              <tr key={c.id} data-testid={`cost-centres-row-${c.id}`} className={rowClass}>
                <Td className="font-medium">
                  <Link to={`/ui/cost-centres/${c.id}`} className="font-mono underline-offset-4 hover:underline">
                    {c.code}
                  </Link>
                </Td>
                <Td>{c.name}</Td>
                <Td className="text-right tabular-nums">{num(c.budget)}</Td>
                <Td className="text-right tabular-nums">{num(c.approvedTotal)}</Td>
                <Td>
                  <UsageBar centre={c} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}

type CentreValues = { code: string; name: string; budget: string };

export function CostCentreForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const editing = id !== undefined;
  const existing = useQuery({
    queryKey: keys.centre(id ?? ""),
    queryFn: () => api<CostCentre>(`/cost-centres/${id}`),
    enabled: editing,
  });
  const [values, setValues] = useState<CentreValues>({ code: "", name: "", budget: "" });
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof CentreValues, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (existing.data && loadedId !== existing.data.id) {
      setValues({ code: existing.data.code, name: existing.data.name, budget: num(existing.data.budget) });
      setLoadedId(existing.data.id);
    }
  }, [existing.data, loadedId]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing
        ? api<CostCentre>(`/cost-centres/${id}`, { method: "PATCH", body })
        : api<CostCentre>("/cost-centres", { method: "POST", body }),
    onSuccess: (centre) => {
      qc.setQueryData(keys.centre(centre.id), centre);
      void qc.invalidateQueries({ queryKey: keys.centres, exact: true });
      navigate(`/ui/cost-centres/${centre.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const body = { code: values.code.trim(), name: values.name, budget: parseNumberInput(values.budget) };
    const result = costCentreCreateSchema.safeParse(body);
    if (!result.success) {
      const next: Partial<Record<keyof CentreValues, string>> = {};
      for (const issue of result.error.issues) {
        const k = String(issue.path[0] ?? "") as keyof CentreValues;
        if (k in values && !next[k]) next[k] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(result.data);
  }

  const set = (k: keyof CentreValues) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  const field = (k: keyof CentreValues, label: string, hint?: string) => {
    const fid = `cost-centres-field-${k}`;
    return (
      <Field id={fid} label={label} error={errors[k]} hint={hint}>
        <Input
          id={fid}
          data-testid={fid}
          value={values[k]}
          onChange={set(k)}
          aria-invalid={errors[k] ? true : undefined}
          aria-describedby={errors[k] ? `${fid}-error` : undefined}
        />
      </Field>
    );
  };

  return (
    <>
      <PageHeader
        title={editing ? "Edit cost centre" : "New cost centre"}
        description={editing ? existing.data?.code : "Only finance can set up cost centres."}
      />
      {editing && existing.error ? (
        <Alert data-testid="cost-centres-alert">{errorMessage(existing.error)}</Alert>
      ) : editing && (!existing.data || loadedId !== existing.data.id) ? (
        <Loading rows={3} />
      ) : (
        <Card className="max-w-xl p-6">
          <form onSubmit={submit} noValidate className="grid gap-5">
            {formError ? (
              <Alert data-testid="cost-centres-form-error">{formError}</Alert>
            ) : null}
            {field("code", "Code", "Two capital letters, a dash and three digits, like CC-104.")}
            {field("name", "Name")}
            {field("budget", "Budget", "Yearly budget in euros, up to 1,000,000.")}
            <div className="flex gap-2">
              <Button type="submit" data-testid="cost-centres-submit" disabled={save.isPending}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => navigate(editing ? `/ui/cost-centres/${id}` : "/ui/cost-centres")}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}
    </>
  );
}

export function CostCentreDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: keys.centre(id), queryFn: () => api<CostCentre>(`/cost-centres/${id}`) });
  const children = useQuery({
    queryKey: keys.centreExpenses(id),
    queryFn: () => api<Expense[]>(`/cost-centres/${id}/expenses`),
    enabled: !!q.data,
  });
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => api<void>(`/cost-centres/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirming(false);
      qc.removeQueries({ queryKey: keys.centre(id) });
      void qc.invalidateQueries({ queryKey: keys.centres, exact: true });
      navigate("/ui/cost-centres");
    },
    onError: (e) => {
      setConfirming(false);
      setActionError(errorMessage(e));
    },
  });

  const c = q.data;
  return (
    <>
      <PageHeader
        title={c ? <span className="font-mono">{c.code}</span> : "Cost centre"}
        description={c?.name}
        actions={
          c ? (
            <>
              <Button variant="outline" data-testid="cost-centres-edit" onClick={() => navigate(`/ui/cost-centres/${id}/edit`)}>
                Edit
              </Button>
              <Button
                variant="destructive"
                data-testid="cost-centres-delete"
                onClick={() => {
                  setActionError(null);
                  setConfirming(true);
                }}
              >
                Delete
              </Button>
            </>
          ) : null
        }
      />
      {q.error || actionError ? (
        <Alert data-testid="cost-centres-alert" className="mb-4">
          {q.error ? errorMessage(q.error) : actionError}
        </Alert>
      ) : null}
      {!c && !q.error ? <Loading rows={4} /> : null}
      {c ? (
        <div className="grid gap-6">
          <Card className="p-6">
            <dl data-testid="cost-centres-detail" className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-sm">
              <dt className="text-muted-foreground">Id</dt>
              <dd className="font-mono text-xs leading-5 break-all">{c.id}</dd>
              <dt className="text-muted-foreground">Code</dt>
              <dd className="font-mono">{c.code}</dd>
              <dt className="text-muted-foreground">Name</dt>
              <dd>{c.name}</dd>
              <dt className="text-muted-foreground">Budget</dt>
              <dd className="tabular-nums">{num(c.budget)}</dd>
              <dt className="text-muted-foreground">Approved total</dt>
              <dd className="tabular-nums">{num(c.approvedTotal)}</dd>
            </dl>
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-4 text-sm text-muted-foreground">
              <UsageBar centre={c} />
              <span>
                {euro(c.approvedTotal)} of {euro(c.budget)} used by approved and paid expenses
              </span>
            </div>
          </Card>
          <section>
            <h2 className="mb-3 text-lg font-semibold">Expenses</h2>
            {children.error ? (
              <Alert data-testid="expenses-alert">{errorMessage(children.error)}</Alert>
            ) : !children.data ? (
              <Loading rows={2} />
            ) : children.data.length === 0 ? (
              <Card data-testid="expenses-empty" className="p-6 text-center text-sm text-muted-foreground">
                No expenses are charged here yet.
              </Card>
            ) : (
              <ExpensesTable rows={children.data} centres={[c]} showCentre={false} />
            )}
          </section>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Delete this cost centre?"
        confirmTestId="cost-centres-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirming(false)}
      >
        A cost centre that has expenses cannot be removed.
      </ConfirmDialog>
    </>
  );
}
