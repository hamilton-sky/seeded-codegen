import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { create } from "zustand";
import type { CostCentre } from "../../shared/costCentres.ts";
import {
  categories,
  expenseCreateSchema,
  moveLabels,
  moves,
  movesFrom,
  moveTo,
  RECEIPT_REQUIRED_ABOVE,
  statuses,
} from "../../shared/expenses.ts";
import type { Expense, ExpensePage, ExpenseStatus, Move } from "../../shared/expenses.ts";
import type { UploadedFile } from "../../shared/files.ts";
import { nextDay, parseNumberInput } from "../../shared/money.ts";
import { ExpensesTable, ReceiptLink, StatusBadge } from "../components/ExpensesTable.tsx";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Label,
  Loading,
  NativeSelect,
  PageHeader,
  PlusIcon,
  Textarea,
} from "../components/ui.tsx";
import { api, downloadCsv } from "../lib/api.ts";
import { errorMessage, keys, useCostCentres } from "../lib/queries.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { cn, euro, num } from "../lib/utils.ts";

const PAGE_SIZE = 20;

/* ------------------------------------------------------------------ list */

type Filters = {
  status: string;
  category: string;
  costCentreId: string;
  claimantId: string;
  amountMin: string;
  amountMax: string;
  spentFrom: string;
  spentTo: string;
};

const noFilters: Filters = {
  status: "",
  category: "",
  costCentreId: "",
  claimantId: "",
  amountMin: "",
  amountMax: "",
  spentFrom: "",
  spentTo: "",
};
const filterKeys = Object.keys(noFilters) as (keyof Filters)[];

function filtersFrom(params: URLSearchParams): Filters {
  const f = { ...noFilters };
  for (const k of filterKeys) f[k] = params.get(k) ?? "";
  return f;
}

/** The API query for the filters the list shows. */
function apiQuery(f: Filters): URLSearchParams {
  const q = new URLSearchParams();
  const put = (name: string, value: string) => {
    if (value.trim() !== "") q.set(name, value.trim());
  };
  put("status", f.status);
  put("category", f.category);
  put("costCentreId", f.costCentreId);
  put("claimantId", f.claimantId);
  put("amount.gte", f.amountMin);
  put("amount.lte", f.amountMax);
  put("spentOn.gte", f.spentFrom);
  if (f.spentTo.trim()) q.set("spentOn.lt", nextDay(f.spentTo.trim()));
  return q;
}

/** Filter values being typed, before Apply. */
const useFilterDraft = create<{
  draft: Filters;
  setField: (k: keyof Filters, v: string) => void;
  load: (f: Filters) => void;
}>()((set) => ({
  draft: noFilters,
  setField: (k, v) => set((s) => ({ draft: { ...s.draft, [k]: v } })),
  load: (f) => set({ draft: f }),
}));

const rangeTestIds: Partial<Record<keyof Filters, string>> = {
  amountMin: "expenses-filter-amount-min",
  amountMax: "expenses-filter-amount-max",
  spentFrom: "expenses-filter-spentOn-min",
  spentTo: "expenses-filter-spentOn-max",
};

function FilterInput({ field, label, list, placeholder }: { field: keyof Filters; label: string; list?: string; placeholder?: string }) {
  const { draft, setField } = useFilterDraft();
  const key = field;
  const testId = rangeTestIds[field] ?? `expenses-filter-${field}`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={testId} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={testId}
        data-testid={testId}
        list={list}
        placeholder={placeholder}
        value={draft[key]}
        onChange={(e) => setField(key, e.target.value)}
        className="h-8"
      />
    </div>
  );
}

function FilterForm({ centres, view }: { centres: CostCentre[]; view: string }) {
  const draft = useFilterDraft((s) => s.draft);
  function apply(e: FormEvent) {
    e.preventDefault();
    const p = new URLSearchParams();
    for (const k of filterKeys) if (draft[k].trim()) p.set(k, draft[k].trim());
    if (view === "board") p.set("view", "board");
    const qs = p.toString();
    navigate(`/ui/expenses${qs ? `?${qs}` : ""}`);
  }
  function clear() {
    useFilterDraft.getState().load(noFilters);
    navigate(view === "board" ? "/ui/expenses?view=board" : "/ui/expenses");
  }
  return (
    <form role="search" onSubmit={apply} className="mb-6 rounded-xl border bg-card p-4 shadow-sm">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <FilterInput field="status" label="Status" list="expense-statuses" placeholder="draft, submitted…" />
        <FilterInput field="category" label="Category" list="expense-categories" placeholder="travel, meals…" />
        <FilterInput field="costCentreId" label="Cost centre" list="expense-centres" placeholder="Cost centre id" />
        <FilterInput field="claimantId" label="Claimant id" placeholder="User name" />
        <FilterInput field="amountMin" label="Amount from" placeholder="0" />
        <FilterInput field="amountMax" label="Amount to" placeholder="5000" />
        <FilterInput field="spentFrom" label="Spent on from" placeholder="YYYY-MM-DD" />
        <FilterInput field="spentTo" label="Spent on to" placeholder="YYYY-MM-DD" />
      </div>
      <datalist id="expense-statuses">
        {statuses.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="expense-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="expense-centres">
        {centres.map((c) => (
          <option key={c.id} value={c.id} label={`${c.code} · ${c.name}`} />
        ))}
      </datalist>
      <div className="mt-4 flex gap-2">
        <Button type="submit" size="sm">
          Apply
        </Button>
        <Button variant="ghost" size="sm" data-testid="expenses-clear-filters" onClick={clear}>
          Clear
        </Button>
      </div>
    </form>
  );
}

function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) {
  return (
    <nav data-testid="expenses-pagination" aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status text-sm text-muted-foreground" aria-live="polite">
        Page {page} of {pages}
      </span>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

const columnTitles: Record<ExpenseStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  paid: "Paid",
};

function Board({
  rows,
  centres,
  onMove,
  pending,
}: {
  rows: Expense[];
  centres: CostCentre[];
  onMove: (id: string, move: Move) => void;
  pending: string | null;
}) {
  const byId = new Map(centres.map((c) => [c.id, c]));
  return (
    <div data-testid="expenses-board" className="grid auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-4 overflow-x-auto pb-2">
      {statuses.map((status) => {
        const cards = rows.filter((r) => r.status === status);
        return (
          <section key={status} aria-label={columnTitles[status]} className="flex min-h-40 flex-col rounded-xl border bg-muted/40 p-3">
            <header className="mb-3 flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold">{columnTitles[status]}</h2>
              <span className="rounded-full bg-background px-2 text-xs tabular-nums text-muted-foreground">{cards.length}</span>
            </header>
            <div className="flex flex-col gap-2">
              <AnimatePresence initial={false}>
                {cards.map((e) => (
                  <motion.article
                    key={e.id}
                    layout
                    layoutId={`card-${e.id}`}
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.18 }}
                    data-testid={`expenses-card-${e.id}`}
                    className="rounded-lg border bg-card p-3 text-sm shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/ui/expenses/${e.id}`} className="font-medium underline-offset-4 hover:underline">
                        {e.description}
                      </Link>
                      <span className="tabular-nums font-medium">{euro(e.amount)}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {byId.get(e.costCentreId)?.code ?? "?"} · {e.category} · {e.spentOn} · {e.claimantId}
                    </p>
                    {movesFrom[e.status].length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {movesFrom[e.status].map((m) => (
                          <Button
                            key={m}
                            size="xs"
                            variant={m === "reject" ? "outline" : "secondary"}
                            data-testid={`expenses-move-${e.id}-${m}`}
                            disabled={pending === e.id}
                            onClick={() => onMove(e.id, m)}
                          >
                            {moveLabels[m]}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </motion.article>
                ))}
              </AnimatePresence>
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function ExpenseList() {
  const qc = useQueryClient();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const view = params.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const applied = filtersFrom(params);
  const filtering = filterKeys.some((k) => applied[k].trim() !== "");

  useEffect(() => {
    useFilterDraft.getState().load(filtersFrom(new URLSearchParams(search)));
  }, [search]);

  const centres = useCostCentres();
  const query = apiQuery(applied);
  if (view === "table") {
    query.set("limit", String(PAGE_SIZE));
    query.set("offset", String((page - 1) * PAGE_SIZE));
  } else {
    query.set("limit", "1000");
  }
  const listKey = keys.expenseList(query.toString());
  const list = useQuery({ queryKey: listKey, queryFn: () => api<ExpensePage>(`/expenses?${query.toString()}`) });

  const [moveError, setMoveError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const move = useMutation<Expense, Error, { id: string; move: Move }, { prev?: ExpensePage }>({
    mutationFn: ({ id, move }) => api<Expense>(`/expenses/${id}/${move}`, { method: "POST" }),
    onMutate: async ({ id, move }) => {
      setMoveError(null);
      await qc.cancelQueries({ queryKey: listKey });
      const prev = qc.getQueryData<ExpensePage>(listKey);
      if (prev) {
        qc.setQueryData<ExpensePage>(listKey, {
          ...prev,
          items: prev.items.map((e) => (e.id === id ? { ...e, status: moveTo[move] } : e)),
        });
      }
      return { prev };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(listKey, ctx.prev);
      setMoveError(err.message);
    },
    onSuccess: (data) => {
      qc.setQueryData(keys.expense(data.id), data);
      const cur = qc.getQueryData<ExpensePage>(listKey);
      if (cur) qc.setQueryData<ExpensePage>(listKey, { ...cur, items: cur.items.map((e) => (e.id === data.id ? data : e)) });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["expenses", "list"] });
      void qc.invalidateQueries({ queryKey: keys.centres });
    },
  });

  async function exportCsv() {
    setExportError(null);
    setExporting(true);
    try {
      const q = apiQuery(applied);
      if (!q.has("status")) q.set("status", statuses.join(","));
      await downloadCsv(q.toString());
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  function goToPage(n: number) {
    const p = new URLSearchParams(search);
    p.set("page", String(n));
    navigate(`/ui/expenses?${p.toString()}`);
  }

  function viewHref(v: string) {
    const p = new URLSearchParams(search);
    p.delete("page");
    p.set("view", v);
    return `/ui/expenses?${p.toString()}`;
  }

  const data = list.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const alert = list.error ? errorMessage(list.error) : (moveError ?? exportError);

  return (
    <>
      <PageHeader
        title="Expenses"
        description={data ? `${data.total} ${data.total === 1 ? "expense" : "expenses"}${filtering ? " match" : ""}` : "Claims filed by staff"}
        actions={
          <>
            <div className="flex rounded-lg border p-0.5" role="group" aria-label="View">
              {(["table", "board"] as const).map((v) => (
                <Link
                  key={v}
                  to={viewHref(v)}
                  aria-current={view === v ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-1 text-sm font-medium text-muted-foreground transition-colors",
                    view === v && "bg-accent text-foreground",
                  )}
                >
                  {v === "table" ? "Table" : "Board"}
                </Link>
              ))}
            </div>
            <Button variant="outline" data-testid="expenses-export" onClick={exportCsv} disabled={exporting}>
              Export CSV
            </Button>
            <Button data-testid="expenses-new" onClick={() => navigate("/ui/expenses/new")}>
              <PlusIcon />
              New
            </Button>
          </>
        }
      />
      <FilterForm centres={centres.data ?? []} view={view} />
      {alert ? (
        <Alert data-testid="expenses-alert" className="mb-4">
          {alert}
        </Alert>
      ) : null}
      {list.error ? null : !data ? (
        <Loading rows={6} />
      ) : data.items.length === 0 && view === "table" ? (
        <Card data-testid="expenses-empty" className="p-10 text-center">
          {filtering ? (
            <>
              <p className="font-medium">No expenses match these filters</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => {
                  useFilterDraft.getState().load(noFilters);
                  navigate("/ui/expenses");
                }}
              >
                Clear filters
              </Button>
            </>
          ) : (
            <>
              <p className="font-medium">No expenses yet</p>
              <p className="mt-1 text-sm text-muted-foreground">File the first one with New.</p>
            </>
          )}
        </Card>
      ) : view === "board" ? (
        <Board
          rows={data.items}
          centres={centres.data ?? []}
          pending={move.isPending ? (move.variables?.id ?? null) : null}
          onMove={(id, m) => move.mutate({ id, move: m })}
        />
      ) : (
        <>
          <ExpensesTable rows={data.items} centres={centres.data ?? []} />
          <Pagination page={page} pages={pages} onPage={goToPage} />
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ form */

type FormValues = {
  costCentreId: string;
  description: string;
  category: string;
  amount: string;
  spentOn: string;
  notes: string;
  receipt: string;
  receiptName: string;
};
type FieldName = Exclude<keyof FormValues, "receiptName">;

const blankForm: FormValues = {
  costCentreId: "",
  description: "",
  category: "",
  amount: "",
  spentOn: "",
  notes: "",
  receipt: "",
  receiptName: "",
};

/** Form drafts, so a new expense left half done is still there when you come back. */
const useExpenseDrafts = create<{
  drafts: Record<string, FormValues>;
  put: (key: string, values: FormValues) => void;
  patch: (key: string, values: Partial<FormValues>) => void;
  drop: (key: string) => void;
}>()((set) => ({
  drafts: {},
  put: (key, values) => set((s) => ({ drafts: { ...s.drafts, [key]: values } })),
  patch: (key, values) =>
    set((s) => ({ drafts: { ...s.drafts, [key]: { ...(s.drafts[key] ?? blankForm), ...values } } })),
  drop: (key) =>
    set((s) => {
      const next = { ...s.drafts };
      delete next[key];
      return { drafts: next };
    }),
}));

function valuesOf(e: Expense): FormValues {
  return {
    costCentreId: e.costCentreId,
    description: e.description,
    category: e.category,
    amount: num(e.amount),
    spentOn: e.spentOn,
    notes: e.notes ?? "",
    receipt: e.receipt ?? "",
    receiptName: e.receipt ?? "",
  };
}

export function ExpenseForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const editing = id !== undefined;
  const draftKey = editing ? `edit:${id}` : "new";
  const centres = useCostCentres();
  const existing = useQuery({
    queryKey: keys.expense(id ?? ""),
    queryFn: () => api<Expense>(`/expenses/${id}`),
    enabled: editing,
  });
  const values = useExpenseDrafts((s) => s.drafts[draftKey]);
  const { put, patch, drop } = useExpenseDrafts.getState();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!editing && !useExpenseDrafts.getState().drafts.new) put("new", blankForm);
  }, [editing, put]);

  useEffect(() => {
    if (editing && existing.data && loadedFor !== existing.data.updatedAt) {
      put(draftKey, valuesOf(existing.data));
      setLoadedFor(existing.data.updatedAt);
    }
  }, [editing, existing.data, loadedFor, draftKey, put]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api<Expense>(`/expenses/${id}`, { method: "PATCH", body })
        : api<Expense>("/expenses", { method: "POST", body }),
    onSuccess: (expense) => {
      drop(draftKey);
      qc.setQueryData(keys.expense(expense.id), expense);
      void qc.invalidateQueries({ queryKey: ["expenses", "list"] });
      void qc.invalidateQueries({ queryKey: keys.centres });
      navigate(`/ui/expenses/${expense.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  async function upload(file: File | undefined) {
    setErrors((er) => ({ ...er, receipt: undefined }));
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const up = await api<UploadedFile>("/files", { method: "POST", form });
      patch(draftKey, { receipt: up.id, receiptName: up.name });
    } catch (e) {
      setErrors((er) => ({ ...er, receipt: errorMessage(e) }));
    } finally {
      setUploading(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!values) return;
    setFormError(null);
    const body: Record<string, unknown> = {
      costCentreId: values.costCentreId,
      description: values.description,
      category: values.category === "" ? undefined : values.category,
      amount: parseNumberInput(values.amount),
      spentOn: values.spentOn.trim() === "" ? undefined : values.spentOn.trim(),
      notes: values.notes === "" ? (editing ? null : undefined) : values.notes,
      receipt: values.receipt === "" ? (editing ? null : undefined) : values.receipt,
    };
    const result = expenseCreateSchema.safeParse(body);
    if (!result.success) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const issue of result.error.issues) {
        const k = String(issue.path[0] ?? "") as FieldName;
        if (k in blankForm && !next[k]) next[k] = issue.message;
      }
      setErrors(next);
      if (Object.keys(next).length === 0) setFormError(result.error.issues[0]?.message ?? "Check the form");
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  const loadingExisting = editing && !existing.error && (!existing.data || loadedFor !== existing.data.updatedAt);

  const attrs = (k: FieldName) => {
    const fid = `expenses-field-${k}`;
    return {
      id: fid,
      "data-testid": fid,
      "aria-invalid": errors[k] ? true : undefined,
      "aria-describedby": errors[k] ? `${fid}-error` : undefined,
    };
  };
  const setValue = (k: FieldName) => (e: { target: { value: string } }) => patch(draftKey, { [k]: e.target.value } as Partial<FormValues>);

  const needsReceipt = values ? (parseNumberInput(values.amount) ?? 0) > RECEIPT_REQUIRED_ABOVE && !values.receipt : false;

  return (
    <>
      <PageHeader
        title={editing ? "Edit expense" : "New expense"}
        description={editing ? existing.data?.description : "It starts as a draft; send it in when it is ready."}
      />
      {editing && existing.error ? (
        <Alert data-testid="expenses-alert">{errorMessage(existing.error)}</Alert>
      ) : loadingExisting || !values ? (
        <Loading rows={5} />
      ) : (
        <Card className="max-w-2xl p-6">
          <form onSubmit={submit} noValidate className="grid gap-5">
            {formError ? <Alert data-testid="expenses-form-error">{formError}</Alert> : null}
            <Field id="expenses-field-description" label="Description" error={errors.description} hint="What it was for, 3 to 120 characters.">
              <Textarea {...attrs("description")} rows={2} value={values.description} onChange={setValue("description")} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="expenses-field-costCentreId" label="Cost centre" error={errors.costCentreId}>
                <NativeSelect {...attrs("costCentreId")} value={values.costCentreId} onChange={setValue("costCentreId")}>
                  <option value=""></option>
                  {(centres.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="expenses-field-category" label="Category" error={errors.category}>
                <NativeSelect {...attrs("category")} value={values.category} onChange={setValue("category")}>
                  <option value=""></option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="expenses-field-amount" label="Amount" error={errors.amount} hint="Euros, up to 5000, like 12.50.">
                <Input {...attrs("amount")} inputMode="decimal" value={values.amount} onChange={setValue("amount")} />
              </Field>
              <Field id="expenses-field-spentOn" label="Spent on" error={errors.spentOn} hint="YYYY-MM-DD, not in the future.">
                <Input {...attrs("spentOn")} placeholder="YYYY-MM-DD" value={values.spentOn} onChange={setValue("spentOn")} />
              </Field>
            </div>
            <Field id="expenses-field-notes" label="Notes" error={errors.notes}>
              <Textarea {...attrs("notes")} value={values.notes} onChange={setValue("notes")} />
            </Field>
            <Field
              id="expenses-field-receipt"
              label="Receipt"
              error={errors.receipt}
              hint={needsReceipt ? `Over ${RECEIPT_REQUIRED_ABOVE} euros: attach a receipt before sending it in.` : "A photo or a PDF."}
            >
              <Input
                {...attrs("receipt")}
                type="file"
                accept="image/*,application/pdf"
                className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-sm file:font-medium file:text-secondary-foreground"
                onChange={(e) => void upload(e.target.files?.[0])}
              />
              {uploading ? (
                <p className="text-sm text-muted-foreground">Uploading…</p>
              ) : values.receipt ? (
                <div className="flex items-center gap-3 text-sm">
                  <a
                    data-testid="expenses-field-receipt-current"
                    href={`/files/${values.receipt}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-4"
                  >
                    {values.receiptName || values.receipt}
                  </a>
                  <Button variant="ghost" size="xs" onClick={() => patch(draftKey, { receipt: "", receiptName: "" })}>
                    Remove
                  </Button>
                </div>
              ) : null}
            </Field>
            <div className="flex gap-2">
              <Button type="submit" data-testid="expenses-submit" disabled={save.isPending || uploading}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button variant="ghost" onClick={() => navigate(editing ? `/ui/expenses/${id}` : "/ui/expenses")}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- detail */

export function ExpenseDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const centres = useCostCentres();
  const q = useQuery({ queryKey: keys.expense(id), queryFn: () => api<Expense>(`/expenses/${id}`) });
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const act = useMutation({
    mutationFn: (m: Move) => api<Expense>(`/expenses/${id}/${m}`, { method: "POST" }),
    onMutate: () => setActionError(null),
    onSuccess: (data) => {
      qc.setQueryData(keys.expense(id), data);
      void qc.invalidateQueries({ queryKey: ["expenses", "list"] });
      void qc.invalidateQueries({ queryKey: keys.centres });
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/expenses/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirming(false);
      qc.removeQueries({ queryKey: keys.expense(id) });
      void qc.invalidateQueries({ queryKey: ["expenses", "list"] });
      void qc.invalidateQueries({ queryKey: keys.centres });
      navigate("/ui/expenses");
    },
    onError: (e) => {
      setConfirming(false);
      setActionError(errorMessage(e));
    },
  });

  const e = q.data;
  const centre = e ? centres.data?.find((c) => c.id === e.costCentreId) : undefined;
  const allowed = e ? movesFrom[e.status] : [];

  return (
    <>
      <PageHeader
        title={e ? e.description : "Expense"}
        description={e ? <StatusBadge status={e.status} /> : undefined}
        actions={
          e ? (
            <>
              <Button variant="outline" data-testid="expenses-edit" onClick={() => navigate(`/ui/expenses/${id}/edit`)}>
                Edit
              </Button>
              <Button
                variant="destructive"
                data-testid="expenses-delete"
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
        <Alert data-testid="expenses-alert" className="mb-4">
          {q.error ? errorMessage(q.error) : actionError}
        </Alert>
      ) : null}
      {!e && !q.error ? <Loading rows={6} /> : null}
      {e ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
          <Card className="p-6">
            <dl data-testid="expenses-detail" className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-sm">
              <dt className="text-muted-foreground">Id</dt>
              <dd className="font-mono text-xs leading-5 break-all">{e.id}</dd>
              <dt className="text-muted-foreground">Cost centre</dt>
              <dd>
                {centre ? (
                  <Link to={`/ui/cost-centres/${centre.id}`} className="font-mono underline-offset-4 hover:underline">
                    {centre.code}
                  </Link>
                ) : centres.data ? (
                  e.costCentreId
                ) : null}
              </dd>
              <dt className="text-muted-foreground">Description</dt>
              <dd>{e.description}</dd>
              <dt className="text-muted-foreground">Category</dt>
              <dd>{e.category}</dd>
              <dt className="text-muted-foreground">Amount</dt>
              <dd className="tabular-nums">{num(e.amount)}</dd>
              <dt className="text-muted-foreground">Spent on</dt>
              <dd className="tabular-nums">{e.spentOn}</dd>
              <dt className="text-muted-foreground">Notes</dt>
              <dd className="whitespace-pre-wrap">{e.notes ?? ""}</dd>
              <dt className="text-muted-foreground">Receipt</dt>
              <dd>
                <ReceiptLink id={e.receipt} />
              </dd>
              <dt className="text-muted-foreground">Status</dt>
              <dd>{e.status}</dd>
              <dt className="text-muted-foreground">Claimant id</dt>
              <dd>{e.claimantId}</dd>
              <dt className="text-muted-foreground">Approved by</dt>
              <dd>{e.approvedBy ?? ""}</dd>
            </dl>
          </Card>
          <Card className="h-fit p-5">
            <h2 className="text-sm font-semibold">Move it along</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {allowed.length === 0 ? "A paid expense stays paid." : `From ${e.status}: ${allowed.map((m) => moveLabels[m]).join(" or ")}.`}
            </p>
            <div className="mt-4 grid gap-2">
              {moves.map((m) => (
                <Button
                  key={m}
                  data-testid={`expenses-action-${m}`}
                  variant={allowed.includes(m) ? (m === "reject" ? "outline" : "default") : "ghost"}
                  className={cn("justify-start", !allowed.includes(m) && "text-muted-foreground")}
                  disabled={act.isPending}
                  onClick={() => act.mutate(m)}
                >
                  {moveLabels[m]}
                </Button>
              ))}
            </div>
          </Card>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Delete this expense?"
        confirmTestId="expenses-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirming(false)}
      >
        Only a draft can be deleted, and only by the person who filed it.
      </ConfirmDialog>
    </>
  );
}
