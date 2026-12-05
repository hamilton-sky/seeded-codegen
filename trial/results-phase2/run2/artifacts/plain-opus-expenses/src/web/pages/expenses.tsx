import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { create } from "zustand";
import {
  CATEGORIES,
  MOVES,
  MOVE_RULES,
  RECEIPT_REQUIRED_ABOVE,
  STATUSES,
  expenseCreateSchema,
  type Expense,
  type ExpensePage,
  type Move,
  type Status,
  type Upload,
} from "../../shared/expenses.ts";
import type { CostCentre } from "../../shared/cost-centres.ts";
import { parseNumberInput, todayIso } from "../../shared/money.ts";
import { Link, api, cn, downloadFile, errorMessage, formatNumber, navigate, useLocation, useSession } from "../lib/core.tsx";
import { check, invalidProps, type FieldErrors } from "../lib/forms.ts";
import { Field } from "../components/shell.tsx";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DetailList,
  FadeIn,
  Input,
  Label,
  LoadingBlock,
  NativeSelect,
  PageHeader,
  Pagination,
  Table,
  Textarea,
  buttonVariants,
  tdClass,
  thClass,
  trClass,
} from "../components/ui.tsx";
import { costCentresQuery } from "./cost-centres.tsx";

const P = "expenses";
const PAGE_SIZE = 20;
const MOVE_LABEL: Record<Move, string> = { submit: "Submit", approve: "Approve", reject: "Reject", reopen: "Reopen", pay: "Pay" };
const STATUS_LABEL: Record<Status, string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  paid: "Paid",
};

function useCostCentreCodes() {
  const q = useQuery(costCentresQuery);
  return useMemo(() => new Map((q.data ?? []).map((c) => [c.id, c.code])), [q.data]);
}

function StatusBadge({ status }: { status: Status }) {
  return <Badge tone={status}>{status}</Badge>;
}

function ReceiptLink({ id, children }: { id: string | null; children?: ReactNode }) {
  if (!id) return null;
  return (
    <a href={`/files/${id}`} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">
      {children ?? "View receipt"}
    </a>
  );
}

/* ---------------- table (also used on a cost centre's page) ---------------- */

export function ExpenseTable({ rows, hideCostCentre }: { rows: Expense[]; hideCostCentre?: boolean }) {
  const codes = useCostCentreCodes();
  return (
    <Table data-testid={`${P}-table`}>
      <thead>
        <tr>
          <th className={thClass}>Description</th>
          {!hideCostCentre && <th className={thClass}>Cost centre</th>}
          <th className={thClass}>Category</th>
          <th className={thClass}>Amount</th>
          <th className={thClass}>Spent on</th>
          <th className={thClass}>Receipt</th>
          <th className={thClass}>Status</th>
          <th className={thClass}>Claimant id</th>
          <th className={thClass}>Approved by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => (
          <tr key={e.id} data-testid={`${P}-row-${e.id}`} className={trClass}>
            <td className={tdClass}>
              <Link to={`/${P}/${e.id}`} className="font-medium underline-offset-4 hover:underline">
                {e.description}
              </Link>
            </td>
            {!hideCostCentre && <td className={`${tdClass} font-mono`}>{codes.get(e.costCentreId) ?? ""}</td>}
            <td className={tdClass}>{e.category}</td>
            <td className={`${tdClass} tabular-nums`}>{formatNumber(e.amount)}</td>
            <td className={`${tdClass} tabular-nums whitespace-nowrap`}>{e.spentOn}</td>
            <td className={tdClass}>
              <ReceiptLink id={e.receipt}>View</ReceiptLink>
            </td>
            <td className={tdClass}>
              <StatusBadge status={e.status} />
            </td>
            <td className={tdClass}>{e.claimantId}</td>
            <td className={tdClass}>{e.approvedBy ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/* ---------------- filters ---------------- */

const FILTER_KEYS = [
  "status",
  "category",
  "costCentreId",
  "claimantId",
  "amount.gte",
  "amount.lte",
  "spentOn.gte",
  "spentOn.to",
] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
type Filters = Partial<Record<FilterKey, string>>;

interface FilterDraftState {
  draft: Filters;
  setField: (k: FilterKey, v: string) => void;
  reset: (f: Filters) => void;
}
const useFilterDraft = create<FilterDraftState>((set) => ({
  draft: {},
  setField: (k, v) => set((s) => ({ draft: { ...s.draft, [k]: v } })),
  reset: (f) => set({ draft: { ...f } }),
}));

function filtersFromSearch(search: URLSearchParams): Filters {
  const f: Filters = {};
  for (const k of FILTER_KEYS) {
    const v = search.get(k);
    if (v) f[k] = v;
  }
  return f;
}

function nextDay(iso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function apiParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams();
  for (const k of FILTER_KEYS) {
    const v = f[k]?.trim();
    if (!v) continue;
    if (k === "spentOn.to") p.set("spentOn.lt", nextDay(v) ?? v);
    else p.set(k, v);
  }
  return p;
}

function FilterForm({ applied, onApply }: { applied: Filters; onApply: (f: Filters) => void }) {
  const { draft, setField, reset } = useFilterDraft();
  const centres = useQuery(costCentresQuery);
  const key = JSON.stringify(applied);
  useEffect(() => {
    reset(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const input = (k: FilterKey, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
    const id = k === "amount.gte"
      ? `${P}-filter-amount-min`
      : k === "amount.lte"
        ? `${P}-filter-amount-max`
        : k === "spentOn.gte"
          ? `${P}-filter-spentOn-min`
          : k === "spentOn.to"
            ? `${P}-filter-spentOn-max`
            : `${P}-filter-${k}`;
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} className="text-xs text-muted-foreground">
          {label}
        </Label>
        <Input id={id} data-testid={id} type="text" value={draft[k] ?? ""} onChange={(e) => setField(k, e.target.value)} {...extra} />
      </div>
    );
  };

  return (
    <Card className="mb-6 p-4">
      <form
        role="search"
        aria-label="Filter expenses"
        onSubmit={(e) => {
          e.preventDefault();
          onApply(draft);
        }}
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
      >
        {input("status", "Status", { list: "expense-statuses", placeholder: "any" })}
        {input("category", "Category", { list: "expense-categories", placeholder: "any" })}
        {input("costCentreId", "Cost centre", { list: "expense-cost-centres", placeholder: "any" })}
        {input("claimantId", "Claimant id", { placeholder: "anyone" })}
        {input("amount.gte", "Amount from", { inputMode: "decimal" })}
        {input("amount.lte", "Amount to", { inputMode: "decimal" })}
        {input("spentOn.gte", "Spent on from", { placeholder: "YYYY-MM-DD" })}
        {input("spentOn.to", "Spent on to", { placeholder: "YYYY-MM-DD" })}
        <datalist id="expense-statuses">
          {STATUSES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="expense-categories">
          {CATEGORIES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="expense-cost-centres">
          {(centres.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {`${c.code} · ${c.name}`}
            </option>
          ))}
        </datalist>
        <div className="col-span-2 flex items-end justify-end gap-2 md:col-span-4">
          <Button
            variant="ghost"
            data-testid={`${P}-clear-filters`}
            onClick={() => {
              reset({});
              onApply({});
            }}
          >
            Clear
          </Button>
          <Button type="submit">Apply</Button>
        </div>
      </form>
    </Card>
  );
}

/* ---------------- list page (table or board) ---------------- */

export function ExpenseList() {
  const { search } = useLocation();
  const session = useSession();
  const view = search.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Number(search.get("page")) || 1);
  const filters = filtersFromSearch(search);
  const hasFilters = Object.keys(filters).length > 0;
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  function go(next: { filters?: Filters; page?: number; view?: string }) {
    const p = new URLSearchParams();
    const f = next.filters ?? filters;
    for (const k of FILTER_KEYS) if (f[k]?.trim()) p.set(k, f[k]!.trim());
    const v = next.view ?? view;
    if (v === "board") p.set("view", "board");
    const pg = next.page ?? 1;
    if (pg > 1 && v !== "board") p.set("page", String(pg));
    const qs = p.toString();
    navigate(`/${P}${qs ? `?${qs}` : ""}`);
  }

  async function exportCsv() {
    setExportError(null);
    setExporting(true);
    try {
      const qs = apiParams(filters).toString();
      await downloadFile(`/${P}.csv${qs ? `?${qs}` : ""}`, `expenses-${todayIso()}.csv`);
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <FadeIn>
      <PageHeader
        title="Expenses"
        subtitle={session.userId ? `Signed in as ${session.userId}${session.role ? ` (${session.role})` : ""}` : "Sign in to file an expense."}
        actions={
          <>
            <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="View">
              {(["table", "board"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => go({ view: v, page: 1 })}
                  className={cn(
                    "rounded px-3 py-1 text-sm transition-colors cursor-pointer",
                    view === v ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v === "table" ? "Table" : "Board"}
                </button>
              ))}
            </div>
            <Button variant="outline" data-testid={`${P}-export`} onClick={exportCsv} disabled={exporting}>
              Export CSV
            </Button>
            <Link to={`/${P}/new`} data-testid={`${P}-new`} className={buttonVariants()}>
              New
            </Link>
          </>
        }
      />
      <FilterForm applied={filters} onApply={(f) => go({ filters: f, page: 1 })} />
      {exportError && (
        <Alert data-testid={`${P}-alert`} className="mb-4">
          {exportError}
        </Alert>
      )}
      {view === "board" ? (
        <ExpenseBoard filters={filters} />
      ) : (
        <ExpenseTableView filters={filters} hasFilters={hasFilters} page={page} onPage={(p) => go({ page: p })} onClear={() => go({ filters: {} })} />
      )}
    </FadeIn>
  );
}

function ExpenseTableView({
  filters,
  hasFilters,
  page,
  onPage,
  onClear,
}: {
  filters: Filters;
  hasFilters: boolean;
  page: number;
  onPage: (p: number) => void;
  onClear: () => void;
}) {
  const params = apiParams(filters);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const qs = params.toString();
  const q = useQuery({
    queryKey: [P, "list", qs],
    queryFn: () => api<ExpensePage>("GET", `/${P}?${qs}`),
    placeholderData: (prev) => prev,
  });
  const centres = useQuery(costCentresQuery);
  if (q.isPending || centres.isPending) return <LoadingBlock rows={6} />;
  if (q.isError) return <Alert data-testid={`${P}-alert`}>{errorMessage(q.error)}</Alert>;
  const { items, total } = q.data;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (items.length === 0 && total === 0) {
    return (
      <Card data-testid={`${P}-empty`} className="space-y-3 p-10 text-center text-sm text-muted-foreground">
        {hasFilters ? (
          <>
            <p>No expenses match these filters.</p>
            <Button variant="outline" size="sm" onClick={onClear}>
              Clear filters
            </Button>
          </>
        ) : (
          <p>No expenses yet. File one with New.</p>
        )}
      </Card>
    );
  }
  return (
    <div aria-busy={q.isFetching && q.isPlaceholderData ? "true" : undefined}>
      <ExpenseTable rows={items} />
      <Pagination testId={`${P}-pagination`} page={page} pageCount={pageCount} onPage={onPage} />
    </div>
  );
}

function useMoveMutation(onError: (msg: string) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, move }: { id: string; move: Move }) => api<Expense>("POST", `/${P}/${id}/${move}`),
    onSuccess: (row) => {
      qc.setQueryData([P, row.id], row);
      qc.invalidateQueries({ queryKey: [P] });
      qc.invalidateQueries({ queryKey: ["cost-centres"] });
    },
    onError: (e) => onError(errorMessage(e)),
  });
}

function ExpenseBoard({ filters }: { filters: Filters }) {
  const codes = useCostCentreCodes();
  const [alert, setAlert] = useState<string | null>(null);
  const move = useMoveMutation(setAlert);
  const base = apiParams(filters);
  const only = base.get("status")?.split(",").filter(Boolean);
  base.delete("status");
  base.set("limit", "200");
  const columns = STATUSES.filter((s) => !only || only.includes(s));
  const results = useQueries({
    queries: columns.map((s) => {
      const p = new URLSearchParams(base);
      p.set("status", s);
      const qs = p.toString();
      return { queryKey: [P, "board", qs], queryFn: () => api<ExpensePage>("GET", `/${P}?${qs}`) };
    }),
  });
  const centres = useQuery(costCentresQuery);
  if (centres.isPending || results.some((r) => r.isPending)) return <LoadingBlock rows={6} />;
  const failed = results.find((r) => r.isError);
  if (failed) return <Alert data-testid={`${P}-alert`}>{errorMessage(failed.error)}</Alert>;

  return (
    <div className="space-y-4">
      {alert && <Alert data-testid={`${P}-alert`}>{alert}</Alert>}
      <div data-testid={`${P}-board`} className="grid auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-4 overflow-x-auto pb-2">
        {columns.map((status, i) => {
          const data = results[i].data!;
          return (
            <section key={status} aria-label={STATUS_LABEL[status]} className="flex min-h-40 flex-col rounded-xl border bg-muted/40 p-3">
              <header className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold">{STATUS_LABEL[status]}</h2>
                <span className="rounded-full bg-background px-2 text-xs tabular-nums text-muted-foreground">{data.total}</span>
              </header>
              <ul className="flex flex-col gap-2">
                <AnimatePresence initial={false}>
                  {data.items.map((e) => (
                    <motion.li
                      key={e.id}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.97 }}
                      transition={{ duration: 0.18 }}
                      data-testid={`${P}-card-${e.id}`}
                      className="rounded-lg border bg-card p-3 shadow-xs"
                    >
                      <Link to={`/${P}/${e.id}`} className="line-clamp-2 text-sm font-medium hover:underline">
                        {e.description}
                      </Link>
                      <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                        <span className="font-mono">{codes.get(e.costCentreId) ?? ""}</span>
                        <span className="tabular-nums font-medium text-foreground">{formatNumber(e.amount)} €</span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {e.claimantId} · {e.spentOn} · {e.category}
                      </div>
                      {MOVES.filter((m) => MOVE_RULES[m].from === e.status).length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {MOVES.filter((m) => MOVE_RULES[m].from === e.status).map((m) => (
                            <Button
                              key={m}
                              size="xs"
                              variant={m === "reject" ? "outline" : "secondary"}
                              data-testid={`${P}-move-${e.id}-${m}`}
                              disabled={move.isPending && move.variables?.id === e.id}
                              onClick={() => {
                                setAlert(null);
                                move.mutate({ id: e.id, move: m });
                              }}
                            >
                              {MOVE_LABEL[m]}
                            </Button>
                          ))}
                        </div>
                      )}
                    </motion.li>
                  ))}
                </AnimatePresence>
                {data.items.length === 0 && <li className="py-6 text-center text-xs text-muted-foreground">Nothing here</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- detail ---------------- */

export function ExpenseDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const session = useSession();
  const codes = useCostCentreCodes();
  const q = useQuery({ queryKey: [P, id], queryFn: () => api<Expense>("GET", `/${P}/${id}`), retry: false });
  const [alert, setAlert] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const move = useMoveMutation(setAlert);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${id}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: [P, id] });
      qc.invalidateQueries({ queryKey: [P] });
      qc.invalidateQueries({ queryKey: ["cost-centres"] });
      navigate(`/${P}`);
    },
    onError: (e) => {
      setConfirm(false);
      setAlert(errorMessage(e));
    },
  });

  const centres = useQuery(costCentresQuery);
  if (q.isPending || centres.isPending) return <LoadingBlock rows={6} />;
  if (q.isError) return <Alert data-testid={`${P}-alert`}>{errorMessage(q.error)}</Alert>;
  const e = q.data;
  const mine = session.userId === e.claimantId;
  const busy = move.isPending;
  return (
    <FadeIn className="space-y-6">
      <PageHeader
        title={e.description}
        subtitle={
          <Link to={`/${P}`} className="hover:underline">
            ← All expenses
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
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm text-muted-foreground">Status</span>
        <StatusBadge status={e.status} />
        <span className="hidden text-sm text-muted-foreground sm:inline">
          {e.status === "draft" && (mine ? "Send it in when ready." : "Only its owner can send it in.")}
          {e.status === "submitted" && "Waiting for a manager."}
          {e.status === "rejected" && "Its owner can reopen it as a draft."}
          {e.status === "approved" && "Waiting for finance to pay it."}
          {e.status === "paid" && "Paid; nothing moves it now."}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {MOVES.map((m) => {
            const next = MOVE_RULES[m].from === e.status;
            return (
              <Button
                key={m}
                size="sm"
                variant={next ? (m === "reject" ? "outline" : "default") : "ghost"}
                className={next ? "" : "text-muted-foreground"}
                data-testid={`${P}-action-${m}`}
                disabled={busy}
                onClick={() => {
                  setAlert(null);
                  move.mutate({ id, move: m });
                }}
              >
                {MOVE_LABEL[m]}
              </Button>
            );
          })}
        </div>
      </Card>
      <DetailList
        testId={`${P}-detail`}
        items={[
          { label: "Id", value: e.id },
          {
            label: "Cost centre",
            value: (
              <Link to={`/cost-centres/${e.costCentreId}`} className="font-mono hover:underline">
                {codes.get(e.costCentreId) ?? ""}
              </Link>
            ),
          },
          { label: "Description", value: e.description },
          { label: "Category", value: e.category },
          { label: "Amount", value: formatNumber(e.amount) },
          { label: "Spent on", value: e.spentOn },
          { label: "Notes", value: <span className="whitespace-pre-wrap">{e.notes ?? ""}</span> },
          { label: "Receipt", value: <ReceiptLink id={e.receipt} /> },
          { label: "Status", value: e.status },
          { label: "Claimant id", value: e.claimantId },
          { label: "Approved by", value: e.approvedBy ?? "" },
        ]}
      />
      <ConfirmDialog
        open={confirm}
        title="Delete this expense?"
        body="Only a draft can be deleted, and only by the person who filed it."
        confirmLabel="Delete"
        confirmTestId={`${P}-confirm-delete`}
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </FadeIn>
  );
}

/* ---------------- form ---------------- */

interface FormValues {
  costCentreId: string;
  description: string;
  category: string;
  amount: string;
  spentOn: string;
  notes: string;
  receipt: Upload | { id: string; name: string } | null;
}

const EMPTY: FormValues = { costCentreId: "", description: "", category: "", amount: "", spentOn: "", notes: "", receipt: null };

/** The new-expense form left half done survives moving to another page. */
const useNewDraft = create<{ values: FormValues; set: (v: Partial<FormValues>) => void; clear: () => void }>((set) => ({
  values: EMPTY,
  set: (v) => set((s) => ({ values: { ...s.values, ...v } })),
  clear: () => set({ values: EMPTY }),
}));

export function ExpenseForm({ id }: { id?: string }) {
  const q = useQuery({
    queryKey: [P, id],
    queryFn: () => api<Expense>("GET", `/${P}/${id}`),
    enabled: Boolean(id),
    retry: false,
  });
  if (id && q.isPending) return <LoadingBlock rows={6} />;
  if (id && q.isError) return <Alert data-testid={`${P}-alert`}>{errorMessage(q.error)}</Alert>;
  return id ? <EditExpense row={q.data!} /> : <NewExpense />;
}

function NewExpense() {
  const { values, set, clear } = useNewDraft();
  return <ExpenseFormInner values={values} set={set} onSaved={clear} />;
}

function EditExpense({ row }: { row: Expense }) {
  const [values, setValues] = useState<FormValues>({
    costCentreId: row.costCentreId,
    description: row.description,
    category: row.category,
    amount: formatNumber(row.amount),
    spentOn: row.spentOn,
    notes: row.notes ?? "",
    receipt: row.receipt ? { id: row.receipt, name: "Current receipt" } : null,
  });
  return <ExpenseFormInner row={row} values={values} set={(v) => setValues((s) => ({ ...s, ...v }))} />;
}

function ExpenseFormInner({
  row,
  values,
  set,
  onSaved,
}: {
  row?: Expense;
  values: FormValues;
  set: (v: Partial<FormValues>) => void;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const centres = useQuery(costCentresQuery);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return api<Upload>("POST", "/files", fd);
    },
    onSuccess: (u) => {
      set({ receipt: u });
      setErrors(({ receipt: _r, ...rest }) => rest);
    },
    onError: (e) => {
      setErrors((s) => ({ ...s, receipt: errorMessage(e) }));
      if (fileRef.current) fileRef.current.value = "";
    },
  });

  const save = useMutation({
    mutationFn: (body: unknown) => (row ? api<Expense>("PATCH", `/${P}/${row.id}`, body) : api<Expense>("POST", `/${P}`, body)),
    onSuccess: (saved) => {
      qc.setQueryData([P, saved.id], saved);
      qc.invalidateQueries({ queryKey: [P] });
      qc.invalidateQueries({ queryKey: ["cost-centres"] });
      onSaved?.();
      navigate(`/${P}/${saved.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const r = check(expenseCreateSchema, {
      costCentreId: values.costCentreId,
      description: values.description,
      category: values.category || undefined,
      amount: parseNumberInput(values.amount),
      spentOn: values.spentOn.trim(),
      notes: values.notes === "" ? null : values.notes,
      receipt: values.receipt?.id ?? null,
    });
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    save.mutate(r.data);
  }

  const f = (k: string) => `${P}-field-${k}`;
  const amountNum = parseNumberInput(values.amount);
  const needsReceipt = Number.isFinite(amountNum) && amountNum > RECEIPT_REQUIRED_ABOVE && !values.receipt;
  const back = row ? `/${P}/${row.id}` : `/${P}`;

  return (
    <FadeIn className="mx-auto max-w-2xl">
      <PageHeader
        title={row ? "Edit expense" : "New expense"}
        subtitle={
          <Link to={back} className="hover:underline">
            ← Back
          </Link>
        }
      />
      {row && row.status !== "draft" && (
        <p className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          This expense is {row.status}. Only a draft can be changed.
        </p>
      )}
      <Card className="p-6">
        <form noValidate onSubmit={submit} className="space-y-5">
          {formError && <Alert data-testid={`${P}-form-error`}>{formError}</Alert>}
          <Field id={f("costCentreId")} label="Cost centre" error={errors.costCentreId}>
            <NativeSelect
              id={f("costCentreId")}
              data-testid={f("costCentreId")}
              value={values.costCentreId}
              onChange={(e) => set({ costCentreId: e.target.value })}
              {...invalidProps(f("costCentreId"), errors.costCentreId)}
            >
              <option value=""></option>
              {(centres.data ?? []).map((c: CostCentre) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id={f("description")} label="Description" error={errors.description} hint="What it was for, 3 to 120 characters.">
            <Textarea
              id={f("description")}
              data-testid={f("description")}
              rows={2}
              value={values.description}
              onChange={(e) => set({ description: e.target.value })}
              {...invalidProps(f("description"), errors.description)}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field id={f("category")} label="Category" error={errors.category}>
              <NativeSelect
                id={f("category")}
                data-testid={f("category")}
                value={values.category}
                onChange={(e) => set({ category: e.target.value })}
                {...invalidProps(f("category"), errors.category)}
              >
                <option value=""></option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={f("amount")} label="Amount" error={errors.amount} hint="Euros, up to 5,000.">
              <Input
                id={f("amount")}
                data-testid={f("amount")}
                type="text"
                inputMode="decimal"
                value={values.amount}
                onChange={(e) => set({ amount: e.target.value })}
                {...invalidProps(f("amount"), errors.amount)}
              />
            </Field>
            <Field id={f("spentOn")} label="Spent on" error={errors.spentOn} hint="YYYY-MM-DD">
              <Input
                id={f("spentOn")}
                data-testid={f("spentOn")}
                type="text"
                placeholder={todayIso()}
                value={values.spentOn}
                onChange={(e) => set({ spentOn: e.target.value })}
                {...invalidProps(f("spentOn"), errors.spentOn)}
              />
            </Field>
          </div>
          <Field id={f("notes")} label="Notes" error={errors.notes}>
            <Textarea
              id={f("notes")}
              data-testid={f("notes")}
              rows={3}
              value={values.notes}
              onChange={(e) => set({ notes: e.target.value })}
              {...invalidProps(f("notes"), errors.notes)}
            />
          </Field>
          <Field
            id={f("receipt")}
            label="Receipt"
            error={errors.receipt}
            hint={needsReceipt ? `A receipt is needed to send in anything over ${RECEIPT_REQUIRED_ABOVE} euros.` : "A photo or a PDF."}
          >
            <Input
              ref={fileRef}
              id={f("receipt")}
              data-testid={f("receipt")}
              type="file"
              accept="image/*,application/pdf"
              className="py-1.5 file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-2 file:text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
              }}
              {...invalidProps(f("receipt"), errors.receipt)}
            />
            {upload.isPending && (
              <p aria-busy="true" className="text-xs text-muted-foreground">
                Uploading…
              </p>
            )}
            {values.receipt && !upload.isPending && (
              <div className="flex items-center gap-3 text-sm">
                <a
                  data-testid={`${f("receipt")}-current`}
                  href={`/files/${values.receipt.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary underline underline-offset-4"
                >
                  {values.receipt.name}
                </a>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    set({ receipt: null });
                    if (fileRef.current) fileRef.current.value = "";
                  }}
                >
                  Remove
                </Button>
              </div>
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Link to={back} className={buttonVariants({ variant: "ghost" })}>
              Cancel
            </Link>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending || upload.isPending}>
              {row ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Card>
    </FadeIn>
  );
}
