import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LayoutGroup, motion } from "motion/react";
import { create } from "zustand";
import { addDays, isRealDate } from "../../shared/common.ts";
import type { CostCentre } from "../../shared/cost-centres.ts";
import { expenseStatuses, movesFrom, moveTarget } from "../../shared/expenses.ts";
import type { Expense, ExpenseMove, ExpensePage } from "../../shared/expenses.ts";
import { ExpenseTable } from "../components/expense-table.tsx";
import { Alert, Button, Card, Input, Label, Loading, Page, PageHeader, StatusBadge } from "../components/ui.tsx";
import { api, downloadCsv } from "../lib/api.ts";
import { invalidateExpenses, keys, useCostCentres, useExpenses } from "../lib/queries.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { cn, labelOf, show } from "../lib/utils.ts";

const PAGE_SIZE = 20;

const filterKeys = [
  "status",
  "category",
  "costCentreId",
  "claimantId",
  "amountMin",
  "amountMax",
  "spentOnMin",
  "spentOnMax",
] as const;
type FilterKey = (typeof filterKeys)[number];
type Filters = Record<FilterKey, string>;

const emptyFilters: Filters = {
  status: "",
  category: "",
  costCentreId: "",
  claimantId: "",
  amountMin: "",
  amountMax: "",
  spentOnMin: "",
  spentOnMax: "",
};

/** Filter drafts: what is typed in the filter form before Apply. */
const useFilterDraft = create<{
  draft: Filters;
  set: (key: FilterKey, value: string) => void;
  replace: (filters: Filters) => void;
}>((set) => ({
  draft: emptyFilters,
  set: (key, value) => set((s) => ({ draft: { ...s.draft, [key]: value } })),
  replace: (filters) => set({ draft: filters }),
}));

function filtersFrom(params: URLSearchParams): Filters {
  const f = { ...emptyFilters };
  for (const k of filterKeys) f[k] = params.get(k) ?? "";
  return f;
}

/** The API query for the applied filters. "Spent on to" includes its day. */
function apiQuery(f: Filters): URLSearchParams {
  const q = new URLSearchParams();
  if (f.status.trim()) q.set("status", f.status.trim());
  if (f.category.trim()) q.set("category", f.category.trim());
  if (f.costCentreId.trim()) q.set("costCentreId", f.costCentreId.trim());
  if (f.claimantId.trim()) q.set("claimantId", f.claimantId.trim());
  if (f.amountMin.trim()) q.set("amount.gte", f.amountMin.trim());
  if (f.amountMax.trim()) q.set("amount.lte", f.amountMax.trim());
  if (f.spentOnMin.trim()) q.set("spentOn.gte", f.spentOnMin.trim());
  const to = f.spentOnMax.trim();
  if (to) q.set("spentOn.lt", isRealDate(to) ? addDays(to, 1) : to);
  return q;
}

function hasFilters(f: Filters): boolean {
  return filterKeys.some((k) => f[k].trim() !== "");
}

function FilterForm({ applied, view }: { applied: Filters; view: string }) {
  const { draft, set, replace } = useFilterDraft();
  const appliedKey = JSON.stringify(applied);
  useEffect(() => {
    replace(JSON.parse(appliedKey) as Filters);
  }, [appliedKey, replace]);

  function go(f: Filters) {
    const q = new URLSearchParams();
    for (const k of filterKeys) if (f[k].trim()) q.set(k, f[k].trim());
    if (view === "board") q.set("view", "board");
    const s = q.toString();
    navigate(`/ui/expenses${s ? `?${s}` : ""}`);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    go(draft);
  }

  const text = (key: FilterKey, testId: string, label: string, placeholder?: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={testId} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={testId}
        data-testid={testId}
        type="text"
        className="h-8"
        placeholder={placeholder}
        value={draft[key]}
        onChange={(e) => set(key, e.target.value)}
      />
    </div>
  );

  return (
    <Card className="mb-6 p-4">
      <form aria-label="Filter expenses" onSubmit={onSubmit} className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
        {text("status", "expenses-filter-status", labelOf("status"), "draft, submitted…")}
        {text("category", "expenses-filter-category", labelOf("category"), "travel, meals…")}
        {text("costCentreId", "expenses-filter-costCentreId", "Cost centre", "cost centre id")}
        {text("claimantId", "expenses-filter-claimantId", labelOf("claimantId"), "user name")}
        {text("amountMin", "expenses-filter-amount-min", "Amount from", "0")}
        {text("amountMax", "expenses-filter-amount-max", "Amount to", "5000")}
        {text("spentOnMin", "expenses-filter-spentOn-min", "Spent on from", "YYYY-MM-DD")}
        {text("spentOnMax", "expenses-filter-spentOn-max", "Spent on to", "YYYY-MM-DD")}
        <div className="col-span-full flex gap-2">
          <Button type="submit" size="sm">
            Apply
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-testid="expenses-clear-filters"
            onClick={() => {
              replace(emptyFilters);
              go(emptyFilters);
            }}
          >
            Clear
          </Button>
        </div>
      </form>
    </Card>
  );
}

const moveLabels: Record<ExpenseMove, string> = {
  submit: "Submit",
  approve: "Approve",
  reject: "Reject",
  reopen: "Reopen",
  pay: "Pay",
};

function Board({
  items,
  centres,
  queryKey,
  onError,
}: {
  items: Expense[];
  centres: CostCentre[] | undefined;
  queryKey: readonly unknown[];
  onError: (message: string | null) => void;
}) {
  const qc = useQueryClient();
  const move = useMutation({
    mutationFn: ({ id, move }: { id: string; move: ExpenseMove }) =>
      api<Expense>(`/expenses/${encodeURIComponent(id)}/${move}`, { method: "POST" }),
    onMutate: async ({ id, move }) => {
      onError(null);
      await qc.cancelQueries({ queryKey });
      const previous = qc.getQueryData<ExpensePage>(queryKey);
      if (previous) {
        qc.setQueryData<ExpensePage>(queryKey, {
          ...previous,
          items: previous.items.map((e) => (e.id === id ? { ...e, status: moveTarget[move] } : e)),
        });
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(queryKey, ctx.previous);
      onError(err.message);
    },
    onSuccess: (saved) => qc.setQueryData(keys.expense(saved.id), saved),
    onSettled: () => invalidateExpenses(qc),
  });
  const codeOf = (id: string) => centres?.find((c) => c.id === id)?.code ?? "";

  return (
    <LayoutGroup>
      <div data-testid="expenses-board" className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        {expenseStatuses.map((status) => {
          const cards = items.filter((e) => e.status === status);
          return (
            <section key={status} aria-label={labelOf(status)} className="flex min-h-40 flex-col rounded-xl border bg-muted/30 p-3">
              <header className="mb-3 flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold">{labelOf(status)}</h2>
                <span className="rounded-full bg-background px-2 text-xs tabular-nums text-muted-foreground">{cards.length}</span>
              </header>
              <div className="flex flex-col gap-2">
                {cards.map((e) => (
                  <motion.article
                    key={e.id}
                    layoutId={`card-${e.id}`}
                    layout
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                    data-testid={`expenses-card-${e.id}`}
                    className="rounded-lg border bg-card p-3 text-card-foreground shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/ui/expenses/${e.id}`} className="text-sm font-medium leading-snug hover:underline">
                        {e.description}
                      </Link>
                      <span className="text-sm font-semibold tabular-nums">{show(e.amount)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <StatusBadge status={e.category} />
                      <span className="font-mono">{codeOf(e.costCentreId)}</span>
                      <span>· {e.claimantId}</span>
                      <span>· {e.spentOn}</span>
                    </div>
                    {movesFrom[e.status].length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {movesFrom[e.status].map((m) => (
                          <Button
                            key={m}
                            size="sm"
                            variant={m === "reject" ? "outline" : "secondary"}
                            data-testid={`expenses-move-${e.id}-${m}`}
                            disabled={move.isPending && move.variables?.id === e.id}
                            onClick={() => move.mutate({ id: e.id, move: m })}
                          >
                            {moveLabels[m]}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </motion.article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

export function ExpenseListPage() {
  const { params } = useLocation();
  const view = params.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const applied = filtersFrom(params);
  const filtered = hasFilters(applied);
  const base = apiQuery(applied);
  if (view === "board") {
    base.set("limit", "1000");
  } else {
    base.set("limit", String(PAGE_SIZE));
    base.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const queryString = base.toString();
  const q = useExpenses(queryString);
  const centres = useCostCentres();
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  function goTo(n: number) {
    const next = new URLSearchParams(params);
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    const s = next.toString();
    navigate(`/ui/expenses${s ? `?${s}` : ""}`);
  }

  function viewHref(v: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (v === "board") next.set("view", "board");
    else next.set("view", "table");
    return `/ui/expenses?${next.toString()}`;
  }

  async function exportCsv() {
    setError(null);
    setExporting(true);
    try {
      await downloadCsv(`/expenses.csv?${apiQuery(applied).toString()}`, "expenses.csv");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  const totalPages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;

  return (
    <Page>
      <PageHeader title="Expenses" description="Claims for travel, meals and more, from draft to paid.">
        <div className="flex rounded-md border p-0.5" role="group" aria-label="View">
          {(["table", "board"] as const).map((v) => (
            <Link
              key={v}
              href={viewHref(v)}
              aria-current={view === v ? "page" : undefined}
              className={cn(
                "rounded px-3 py-1 text-sm text-muted-foreground transition-colors",
                view === v && "bg-accent text-foreground",
              )}
            >
              {v === "table" ? "Table" : "Board"}
            </Link>
          ))}
        </div>
        <Button variant="outline" data-testid="expenses-export" disabled={exporting} onClick={() => void exportCsv()}>
          Export CSV
        </Button>
        <Button data-testid="expenses-new" onClick={() => navigate("/ui/expenses/new")}>
          New
        </Button>
      </PageHeader>
      <FilterForm applied={applied} view={view} />
      {error ? (
        <Alert data-testid="expenses-alert" className="mb-4">
          {error}
        </Alert>
      ) : null}
      {q.isPending ? (
        <Loading rows={6} />
      ) : q.isError ? (
        error ? null : <Alert data-testid="expenses-alert">{q.error.message}</Alert>
      ) : q.data.items.length === 0 && q.data.total === 0 ? (
        <Card data-testid="expenses-empty" className="p-10 text-center text-sm text-muted-foreground">
          {filtered ? (
            <div className="grid justify-items-center gap-3">
              <p>No expenses match these filters.</p>
              <Button variant="outline" size="sm" onClick={() => navigate(view === "board" ? "/ui/expenses?view=board" : "/ui/expenses")}>
                Show all expenses
              </Button>
            </div>
          ) : (
            <p>No expenses yet. File the first one with New.</p>
          )}
        </Card>
      ) : view === "board" ? (
        <Board items={q.data.items} centres={centres.data} queryKey={keys.expenseList(queryString)} onError={setError} />
      ) : (
        <>
          <ExpenseTable rows={q.data.items} centres={centres.data} />
          <nav data-testid="expenses-pagination" aria-label="Pagination" className="mt-4 flex items-center justify-between gap-4">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goTo(page - 1)}>
              Previous
            </Button>
            <span className="pf-pagination-status text-sm text-muted-foreground">
              Page {page} of {totalPages} · {q.data.total} expenses
            </span>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => goTo(page + 1)}>
              Next
            </Button>
          </nav>
        </>
      )}
    </Page>
  );
}
