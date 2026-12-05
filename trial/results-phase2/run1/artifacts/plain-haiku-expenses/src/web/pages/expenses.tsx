import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { expenseInput } from "../../shared/expense.ts";
import { addDays, isRealDate } from "../../shared/money.ts";
import { STATUSES } from "../../shared/expense.ts";
import { api, errorText } from "../lib/api.ts";
import type { Expense, ExpenseInput, MoveName } from "../lib/api.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { fieldErrors, toNumber } from "../lib/form.ts";
import { useExpenseFilters } from "../lib/stores.ts";
import type { FilterDraft } from "../lib/stores.ts";
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  Empty,
  Field,
  Input,
  Loading,
  PageSection,
  Select,
  Textarea,
  bodyCell,
  headCell,
} from "../components/ui.tsx";

const PAGE_SIZE = 20;
const CATEGORY_OPTIONS = ["travel", "meals", "lodging", "equipment", "other"];

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  paid: "Paid",
};

const MOVE_LABEL: Record<MoveName, string> = {
  submit: "Submit",
  approve: "Approve",
  reject: "Reject",
  reopen: "Reopen",
  pay: "Pay",
};

// The moves a card can make from each status.
const MOVES_FROM: Record<string, MoveName[]> = {
  draft: ["submit"],
  submitted: ["approve", "reject"],
  rejected: ["reopen"],
  approved: ["pay"],
  paid: [],
};

const FILTER_KEYS = ["status", "category", "costCentreId", "claimantId", "amount.gte", "amount.lte", "spentOn.gte", "spentOn.lt"];

function filterParams(search: URLSearchParams): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    const value = search.get(key);
    if (value) params[key] = value;
  }
  return params;
}

function draftFromParams(search: URLSearchParams): FilterDraft {
  const until = search.get("spentOn.lt") ?? "";
  return {
    status: search.get("status") ?? "",
    category: search.get("category") ?? "",
    costCentreId: search.get("costCentreId") ?? "",
    claimantId: search.get("claimantId") ?? "",
    amountMin: search.get("amount.gte") ?? "",
    amountMax: search.get("amount.lte") ?? "",
    spentOnMin: search.get("spentOn.gte") ?? "",
    // The API's upper bound is exclusive; the form shows the last day included.
    spentOnMax: isRealDate(until) ? addDays(until, -1) : "",
  };
}

function searchFromDraft(draft: FilterDraft, view: string): URLSearchParams {
  const params = new URLSearchParams();
  const put = (key: string, value: string) => {
    if (value.trim()) params.set(key, value.trim());
  };
  put("status", draft.status);
  put("category", draft.category);
  put("costCentreId", draft.costCentreId);
  put("claimantId", draft.claimantId);
  put("amount.gte", draft.amountMin);
  put("amount.lte", draft.amountMax);
  put("spentOn.gte", draft.spentOnMin);
  if (isRealDate(draft.spentOnMax.trim())) params.set("spentOn.lt", addDays(draft.spentOnMax.trim(), 1));
  if (view === "board") params.set("view", "board");
  return params;
}

function withQuery(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function ExpenseTable({
  items,
  codeById,
  showCentre = true,
}: {
  items: Expense[];
  codeById: Map<string, string>;
  showCentre?: boolean;
}) {
  if (items.length === 0) {
    return <Empty testId="expenses-empty">No expenses here yet.</Empty>;
  }
  return (
    <DataTable testId="expenses-table">
      <thead>
        <tr className="border-b">
          <th className={headCell}>Description</th>
          <th className={headCell}>Category</th>
          {showCentre ? <th className={headCell}>Cost centre</th> : null}
          <th className={headCell}>Amount</th>
          <th className={headCell}>Spent on</th>
          <th className={headCell}>Status</th>
          <th className={headCell}>Claimant id</th>
          <th className={headCell}>Approved by</th>
        </tr>
      </thead>
      <tbody>
        {items.map((expense) => (
          <tr key={expense.id} data-testid={`expenses-row-${expense.id}`} className="border-b last:border-0">
            <td className={bodyCell}>
              <Link to={`/ui/expenses/${expense.id}`} className="font-medium underline-offset-4 hover:underline">
                {expense.description}
              </Link>
            </td>
            <td className={bodyCell}>{expense.category}</td>
            {showCentre ? <td className={bodyCell}>{codeById.get(expense.costCentreId) ?? ""}</td> : null}
            <td className={bodyCell}>{expense.amount}</td>
            <td className={bodyCell}>{expense.spentOn}</td>
            <td className={bodyCell}>{expense.status}</td>
            <td className={bodyCell}>{expense.claimantId}</td>
            <td className={bodyCell}>{expense.approvedBy ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function Board({
  items,
  codeById,
  pending,
  onMove,
}: {
  items: Expense[];
  codeById: Map<string, string>;
  pending: boolean;
  onMove: (id: string, move: MoveName) => void;
}) {
  return (
    <div data-testid="expenses-board" className="grid gap-4 md:grid-cols-5">
      {STATUSES.map((status) => {
        const cards = items.filter((expense) => expense.status === status);
        return (
          <section
            key={status}
            data-testid={`expenses-column-${status}`}
            className="grid content-start gap-2 rounded-xl border bg-muted/40 p-3"
          >
            <h2 className="text-sm font-semibold">
              {STATUS_LABEL[status]} <span className="text-muted-foreground">({cards.length})</span>
            </h2>
            {cards.map((expense) => (
              <motion.article
                key={expense.id}
                data-testid={`expenses-card-${expense.id}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="grid gap-2 rounded-lg border bg-card p-3 text-sm shadow-sm"
              >
                <Link to={`/ui/expenses/${expense.id}`} className="font-medium hover:underline">
                  {expense.description}
                </Link>
                <div className="text-muted-foreground">
                  {codeById.get(expense.costCentreId) ?? ""} · {expense.amount} €
                </div>
                <div className="flex flex-wrap gap-2">
                  {(MOVES_FROM[status] ?? []).map((move) => (
                    <Button
                      key={move}
                      size="sm"
                      variant="outline"
                      data-testid={`expenses-move-${expense.id}-${move}`}
                      disabled={pending}
                      onClick={() => onMove(expense.id, move)}
                    >
                      {MOVE_LABEL[move]}
                    </Button>
                  ))}
                </div>
              </motion.article>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function ExpenseList() {
  const url = useLocation();
  const search = url.searchParams;
  const view = search.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const queryClient = useQueryClient();

  const draft = useExpenseFilters((state) => state.draft);
  const setField = useExpenseFilters((state) => state.setField);
  const replaceDraft = useExpenseFilters((state) => state.replace);
  const appliedSearch = url.search;
  useEffect(() => {
    replaceDraft(draftFromParams(new URLSearchParams(appliedSearch)));
  }, [appliedSearch, replaceDraft]);

  const isBoard = view === "board";
  const listParams = {
    ...filterParams(search),
    limit: String(isBoard ? 100 : PAGE_SIZE),
    offset: String(isBoard ? 0 : (page - 1) * PAGE_SIZE),
  };

  const list = useQuery({
    queryKey: ["expenses", "list", listParams],
    queryFn: () => api.expenses.list(listParams),
    placeholderData: keepPreviousData,
  });
  const centres = useQuery({ queryKey: ["cost-centres"], queryFn: api.costCentres.list });
  const codeById = useMemo(
    () => new Map((centres.data ?? []).map((centre) => [centre.id, centre.code])),
    [centres.data],
  );

  const move = useMutation({
    mutationFn: ({ id, move: name }: { id: string; move: MoveName }) => api.expenses.move(id, name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
      void queryClient.invalidateQueries({ queryKey: ["cost-centres"] });
    },
  });

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Object.keys(filterParams(search)).length > 0;

  function goToPage(target: number) {
    const params = new URLSearchParams(search);
    params.set("page", String(target));
    navigate(withQuery("/ui/expenses", params));
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate(withQuery("/ui/expenses", searchFromDraft(draft, view)));
  }

  function viewLink(target: "table" | "board") {
    const params = new URLSearchParams(search);
    params.delete("page");
    params.set("view", target);
    return withQuery("/ui/expenses", params);
  }

  return (
    <PageSection
      title="Expenses"
      actions={
        <>
          <Link to={viewLink("table")} data-testid="expenses-view-table" className={viewClass(!isBoard)}>
            Table
          </Link>
          <Link to={viewLink("board")} data-testid="expenses-view-board" className={viewClass(isBoard)}>
            Board
          </Link>
          <Button data-testid="expenses-new" onClick={() => navigate("/ui/expenses/new")}>
            New
          </Button>
        </>
      }
    >
      <form
        role="search"
        onSubmit={apply}
        className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field id="expenses-filter-status" label="Status">
          <Input
            id="expenses-filter-status"
            data-testid="expenses-filter-status"
            value={draft.status}
            onChange={(e) => setField("status", e.target.value)}
          />
        </Field>
        <Field id="expenses-filter-category" label="Category">
          <Input
            id="expenses-filter-category"
            data-testid="expenses-filter-category"
            value={draft.category}
            onChange={(e) => setField("category", e.target.value)}
          />
        </Field>
        <Field id="expenses-filter-costCentreId" label="Cost centre">
          <Input
            id="expenses-filter-costCentreId"
            data-testid="expenses-filter-costCentreId"
            value={draft.costCentreId}
            onChange={(e) => setField("costCentreId", e.target.value)}
          />
        </Field>
        <Field id="expenses-filter-claimantId" label="Claimant id">
          <Input
            id="expenses-filter-claimantId"
            data-testid="expenses-filter-claimantId"
            value={draft.claimantId}
            onChange={(e) => setField("claimantId", e.target.value)}
          />
        </Field>
        <Field id="expenses-filter-amount-min" label="Amount from">
          <Input
            id="expenses-filter-amount-min"
            data-testid="expenses-filter-amount-min"
            value={draft.amountMin}
            onChange={(e) => setField("amountMin", e.target.value)}
          />
        </Field>
        <Field id="expenses-filter-amount-max" label="Amount to">
          <Input
            id="expenses-filter-amount-max"
            data-testid="expenses-filter-amount-max"
            value={draft.amountMax}
            onChange={(e) => setField("amountMax", e.target.value)}
          />
        </Field>
        <Field id="expenses-filter-spentOn-min" label="Spent on from">
          <Input
            id="expenses-filter-spentOn-min"
            data-testid="expenses-filter-spentOn-min"
            placeholder="YYYY-MM-DD"
            value={draft.spentOnMin}
            onChange={(e) => setField("spentOnMin", e.target.value)}
          />
        </Field>
        <Field id="expenses-filter-spentOn-max" label="Spent on to">
          <Input
            id="expenses-filter-spentOn-max"
            data-testid="expenses-filter-spentOn-max"
            placeholder="YYYY-MM-DD"
            value={draft.spentOnMax}
            onChange={(e) => setField("spentOnMax", e.target.value)}
          />
        </Field>
        <div className="flex items-end gap-2">
          <Button type="submit">Apply</Button>
          <Button variant="outline" data-testid="expenses-clear-filters" onClick={() => navigate("/ui/expenses")}>
            Clear
          </Button>
        </div>
      </form>

      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <Alert testId="expenses-alert">{errorText(list.error)}</Alert>
      ) : (
        <div aria-busy={list.isFetching ? "true" : undefined} className="grid gap-4">
          {move.isError ? <Alert testId="expenses-alert">{errorText(move.error)}</Alert> : null}
          {isBoard ? (
            <Board
              items={list.data.items}
              codeById={codeById}
              pending={move.isPending}
              onMove={(id, name) => move.mutate({ id, move: name })}
            />
          ) : list.data.items.length === 0 ? (
            <Empty testId="expenses-empty">
              <p>{hasFilters ? "No expenses match these filters." : "No expenses yet."}</p>
              {hasFilters ? (
                <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate("/ui/expenses")}>
                  Clear filters
                </Button>
              ) : null}
            </Empty>
          ) : (
            <>
              <ExpenseTable items={list.data.items} codeById={codeById} />
              <nav data-testid="expenses-pagination" aria-label="Pagination" className="flex items-center justify-between">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                  Previous
                </Button>
                <span className="pf-pagination-status text-sm text-muted-foreground">Page {page}</span>
                <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => goToPage(page + 1)}>
                  Next
                </Button>
              </nav>
            </>
          )}
        </div>
      )}
    </PageSection>
  );
}

function viewClass(active: boolean): string {
  return `inline-flex h-9 items-center rounded-md px-3 text-sm font-medium ${
    active ? "bg-primary text-primary-foreground" : "border border-input hover:bg-accent"
  }`;
}

export function ExpenseForm({ id }: { id?: string }) {
  const existing = useQuery({
    queryKey: ["expenses", id],
    queryFn: () => api.expenses.get(id ?? ""),
    enabled: Boolean(id),
  });

  if (id && existing.isPending) return <Loading />;
  if (id && existing.isError) return <Alert testId="expenses-alert">{errorText(existing.error)}</Alert>;
  return <ExpenseFormBody key={existing.data?.id ?? "new"} id={id} initial={existing.data ?? null} />;
}

type FormValues = {
  costCentreId: string;
  description: string;
  category: string;
  amount: string;
  spentOn: string;
  notes: string;
  receipt: string | null;
  receiptName: string | null;
};

type FormField = Exclude<keyof FormValues, "receiptName">;

function ExpenseFormBody({ id, initial }: { id?: string; initial: Expense | null }) {
  const queryClient = useQueryClient();
  const centres = useQuery({ queryKey: ["cost-centres"], queryFn: api.costCentres.list });
  const [values, setValues] = useState<FormValues>({
    costCentreId: initial?.costCentreId ?? "",
    description: initial?.description ?? "",
    category: initial?.category ?? "",
    amount: initial ? String(initial.amount) : "",
    spentOn: initial?.spentOn ?? "",
    notes: initial?.notes ?? "",
    receipt: initial?.receipt ?? null,
    receiptName: null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: (file: File) => api.files.upload(file),
    onSuccess: (uploaded) => setValues((current) => ({ ...current, receipt: uploaded.id, receiptName: uploaded.name })),
    onError: (error) => setFormError(errorText(error)),
  });

  const save = useMutation({
    mutationFn: (input: ExpenseInput) => (id ? api.expenses.update(id, input) : api.expenses.create(input)),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
      void queryClient.invalidateQueries({ queryKey: ["cost-centres"] });
      navigate(`/ui/expenses/${row.id}`);
    },
    onError: (error) => setFormError(errorText(error)),
  });

  function setField(field: FormField, value: string | null) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function chooseReceipt(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) upload.mutate(file);
    event.target.value = "";
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = expenseInput.safeParse({
      costCentreId: values.costCentreId,
      description: values.description,
      category: values.category,
      amount: toNumber(values.amount),
      spentOn: values.spentOn,
      notes: values.notes.trim() === "" ? null : values.notes,
      receipt: values.receipt,
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  const invalid = (field: FormField) => (errors[field] ? "true" : undefined);

  return (
    <PageSection title={id ? "Edit expense" : "New expense"}>
      <form noValidate onSubmit={submit} className="grid max-w-xl gap-4">
        {formError ? <Alert testId="expenses-form-error">{formError}</Alert> : null}

        <Field id="expenses-field-costCentreId" label="Cost centre" error={errors.costCentreId}>
          <Select
            id="expenses-field-costCentreId"
            data-testid="expenses-field-costCentreId"
            value={values.costCentreId}
            aria-invalid={invalid("costCentreId")}
            onChange={(e) => setField("costCentreId", e.target.value)}
          >
            <option value="" />
            {(centres.data ?? []).map((centre) => (
              <option key={centre.id} value={centre.id}>
                {centre.code}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="expenses-field-description" label="Description" error={errors.description}>
          <Input
            id="expenses-field-description"
            data-testid="expenses-field-description"
            value={values.description}
            aria-invalid={invalid("description")}
            onChange={(e) => setField("description", e.target.value)}
          />
        </Field>

        <Field id="expenses-field-category" label="Category" error={errors.category}>
          <Select
            id="expenses-field-category"
            data-testid="expenses-field-category"
            value={values.category}
            aria-invalid={invalid("category")}
            onChange={(e) => setField("category", e.target.value)}
          >
            <option value="" />
            {CATEGORY_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="expenses-field-amount" label="Amount" error={errors.amount}>
          <Input
            id="expenses-field-amount"
            data-testid="expenses-field-amount"
            inputMode="decimal"
            value={values.amount}
            aria-invalid={invalid("amount")}
            onChange={(e) => setField("amount", e.target.value)}
          />
        </Field>

        <Field id="expenses-field-spentOn" label="Spent on" error={errors.spentOn}>
          <Input
            id="expenses-field-spentOn"
            data-testid="expenses-field-spentOn"
            placeholder="YYYY-MM-DD"
            value={values.spentOn}
            aria-invalid={invalid("spentOn")}
            onChange={(e) => setField("spentOn", e.target.value)}
          />
        </Field>

        <Field id="expenses-field-notes" label="Notes" error={errors.notes}>
          <Textarea
            id="expenses-field-notes"
            data-testid="expenses-field-notes"
            value={values.notes}
            aria-invalid={invalid("notes")}
            onChange={(e) => setField("notes", e.target.value)}
          />
        </Field>

        <Field id="expenses-field-receipt" label="Receipt" error={errors.receipt}>
          <input
            id="expenses-field-receipt"
            data-testid="expenses-field-receipt"
            type="file"
            accept="image/*,application/pdf"
            onChange={chooseReceipt}
            className="text-sm file:mr-3 file:rounded-md file:border file:px-3 file:py-1.5"
          />
          {upload.isPending ? (
            <span aria-busy="true" className="text-sm text-muted-foreground">
              Uploading…
            </span>
          ) : null}
          {values.receipt ? (
            <div data-testid="expenses-field-receipt-current" className="text-sm">
              <a href={`/files/${values.receipt}`} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                {values.receiptName ?? "Current receipt"}
              </a>
            </div>
          ) : null}
        </Field>

        <div className="flex gap-2">
          <Button type="submit" data-testid="expenses-submit" disabled={save.isPending}>
            {id ? "Save" : "Create"}
          </Button>
          <Button variant="outline" onClick={() => navigate(id ? `/ui/expenses/${id}` : "/ui/expenses")}>
            Cancel
          </Button>
        </div>
      </form>
    </PageSection>
  );
}

export function ExpenseDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const row = useQuery({ queryKey: ["expenses", id], queryFn: () => api.expenses.get(id) });
  const centres = useQuery({ queryKey: ["cost-centres"], queryFn: api.costCentres.list });
  const [confirmOpen, setConfirmOpen] = useState(false);

  const move = useMutation({
    mutationFn: (name: MoveName) => api.expenses.move(id, name),
    onSuccess: (updated) => {
      queryClient.setQueryData(["expenses", id], updated);
      void queryClient.invalidateQueries({ queryKey: ["expenses", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["cost-centres"] });
    },
  });

  const remove = useMutation({
    mutationFn: () => api.expenses.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
      void queryClient.invalidateQueries({ queryKey: ["cost-centres"] });
      navigate("/ui/expenses");
    },
  });

  if (row.isPending) {
    return (
      <PageSection title="Expense">
        <Loading />
      </PageSection>
    );
  }
  if (row.isError) {
    return (
      <PageSection title="Expense">
        <Alert testId="expenses-alert">{errorText(row.error)}</Alert>
      </PageSection>
    );
  }

  const expense = row.data;
  const actionError = move.error ?? remove.error;
  const code = (centres.data ?? []).find((centre) => centre.id === expense.costCentreId)?.code ?? "";

  return (
    <PageSection title={expense.description}>
      <div className="grid gap-6">
        {actionError ? <Alert testId="expenses-alert">{errorText(actionError)}</Alert> : null}
        <dl data-testid="expenses-detail" className="grid max-w-2xl grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Id</dt>
          <dd>{expense.id}</dd>
          <dt className="text-muted-foreground">Description</dt>
          <dd>{expense.description}</dd>
          <dt className="text-muted-foreground">Category</dt>
          <dd>{expense.category}</dd>
          <dt className="text-muted-foreground">Cost centre</dt>
          <dd>{code}</dd>
          <dt className="text-muted-foreground">Amount</dt>
          <dd>{expense.amount}</dd>
          <dt className="text-muted-foreground">Spent on</dt>
          <dd>{expense.spentOn}</dd>
          <dt className="text-muted-foreground">Notes</dt>
          <dd>{expense.notes ?? ""}</dd>
          <dt className="text-muted-foreground">Receipt</dt>
          <dd>
            {expense.receipt ? (
              <a href={`/files/${expense.receipt}`} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                Open receipt
              </a>
            ) : (
              ""
            )}
          </dd>
          <dt className="text-muted-foreground">Status</dt>
          <dd>{expense.status}</dd>
          <dt className="text-muted-foreground">Claimant id</dt>
          <dd>{expense.claimantId}</dd>
          <dt className="text-muted-foreground">Approved by</dt>
          <dd>{expense.approvedBy ?? ""}</dd>
        </dl>

        <div className="flex flex-wrap gap-2">
          {expense.status === "draft" ? (
            <>
              <Button variant="outline" data-testid="expenses-edit" onClick={() => navigate(`/ui/expenses/${id}/edit`)}>
                Edit
              </Button>
              <Button variant="destructive" data-testid="expenses-delete" onClick={() => setConfirmOpen(true)}>
                Delete
              </Button>
            </>
          ) : null}
          {(MOVES_FROM[expense.status] ?? []).map((name) => (
            <Button
              key={name}
              data-testid={`expenses-action-${name}`}
              disabled={move.isPending}
              onClick={() => move.mutate(name)}
            >
              {MOVE_LABEL[name]}
            </Button>
          ))}
        </div>

        <ConfirmDialog
          open={confirmOpen}
          title="Delete this expense?"
          body="A draft expense is removed for good."
          confirmLabel="Delete"
          confirmTestId="expenses-confirm-delete"
          onConfirm={() => {
            setConfirmOpen(false);
            remove.mutate();
          }}
          onCancel={() => setConfirmOpen(false)}
        />
      </div>
    </PageSection>
  );
}
