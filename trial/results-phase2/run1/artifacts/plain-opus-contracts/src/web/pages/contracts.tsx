import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import {
  Badge,
  Button,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  SelectField,
  TextArea,
  TextField,
  type TableColumn,
} from "panel-frame-ui";
import {
  END_AFTER_START,
  contractCreateSchema,
  contractUpdateSchema,
  type Contract,
  type ContractMove,
  type ContractStatus,
} from "../../shared/contracts.ts";
import type { Supplier } from "../../shared/suppliers.ts";
import { api, ApiError, errorMessage, uploadFile, type Page } from "../api.ts";
import { Busy, DataTable, ErrorAlert, ListPagination } from "../components.tsx";
import { check, inDays, labelOf, show, toNumber } from "../format.ts";
import { Link, navigate, useLocation, withQuery } from "../router.tsx";

const PAGE_SIZE = 10;

const statusTone: Record<ContractStatus, "neutral" | "success" | "warning" | "danger" | "accent"> = {
  draft: "neutral",
  active: "success",
  terminated: "danger",
  expired: "warning",
};

function FileLink({ id }: { id: string | null }) {
  if (!id) return null;
  return (
    <a href={`/files/${id}`} target="_blank" rel="noreferrer">
      {id}
    </a>
  );
}

export const contractColumns: TableColumn<Contract>[] = [
  { key: "title", header: labelOf("title"), cell: (c) => <Link to={`/contracts/${c.id}`}>{c.title}</Link> },
  { key: "supplierId", header: "Supplier", cell: (c) => c.supplierName },
  { key: "annualValue", header: labelOf("annualValue"), cell: (c) => show(c.annualValue), align: "end" },
  { key: "startDate", header: labelOf("startDate"), cell: (c) => c.startDate },
  { key: "endDate", header: labelOf("endDate"), cell: (c) => c.endDate },
  { key: "noticeDays", header: labelOf("noticeDays"), cell: (c) => show(c.noticeDays), align: "end" },
  { key: "renewalMonths", header: labelOf("renewalMonths"), cell: (c) => show(c.renewalMonths), align: "end" },
  { key: "owner", header: labelOf("owner"), cell: (c) => c.owner },
  { key: "document", header: labelOf("document"), cell: (c) => <FileLink id={c.document} /> },
  { key: "reference", header: labelOf("reference"), cell: (c) => c.reference },
  { key: "noticeBy", header: labelOf("noticeBy"), cell: (c) => c.noticeBy },
  { key: "status", header: labelOf("status"), cell: (c) => c.status },
];

/* ---------- list ---------- */

const FILTER_KEYS = [
  "q",
  "supplierId",
  "status",
  "endDate.gte",
  "endDate.lte",
  "noticeBy.gte",
  "noticeBy.lte",
  "annualValue.gte",
  "annualValue.lte",
] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
type Filters = Record<FilterKey, string>;
const noFilters = Object.fromEntries(FILTER_KEYS.map((k) => [k, ""])) as Filters;

type FilterState = {
  draft: Filters;
  load: (f: Filters) => void;
  set: (key: FilterKey, value: string) => void;
};

/** The filter form's typed but not yet applied values. */
const useContractFilters = create<FilterState>((set) => ({
  draft: noFilters,
  load: (draft) => set({ draft }),
  set: (key, value) => set((s) => ({ draft: { ...s.draft, [key]: value } })),
}));

function filtersFrom(search: URLSearchParams): Filters {
  return Object.fromEntries(FILTER_KEYS.map((k) => [k, search.get(k) ?? ""])) as Filters;
}

export function ContractList() {
  const { search } = useLocation();
  const applied = filtersFrom(search);
  const page = Math.max(1, Number(search.get("page")) || 1);
  const appliedKey = JSON.stringify(applied);
  const filters = useContractFilters();

  useEffect(() => {
    useContractFilters.getState().load(JSON.parse(appliedKey) as Filters);
  }, [appliedKey]);

  const query = useQuery({
    queryKey: ["contracts", "list", applied, page],
    queryFn: () =>
      api<Page<Contract>>(
        "GET",
        withQuery("/contracts", { ...applied, limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) }),
      ),
  });

  const filtered = FILTER_KEYS.some((k) => applied[k] !== "");

  function apply(e: FormEvent) {
    e.preventDefault();
    navigate(withQuery("/contracts", filters.draft));
  }
  function clear() {
    filters.load(noFilters);
    navigate("/contracts");
  }
  function dueSoon() {
    navigate(withQuery("/contracts", { status: "active", "noticeBy.gte": inDays(0), "noticeBy.lte": inDays(42) }));
  }

  const input = (key: FilterKey, id: string, label: string, type = "text") => (
    <TextField
      id={id}
      data-testid={id}
      label={label}
      type={type}
      value={filters.draft[key]}
      onChange={(e) => filters.set(key, e.target.value)}
    />
  );

  return (
    <>
      <PageHeader
        title="Contracts"
        description="Soonest end first. Give notice by the date in the Notice by column."
        actions={
          <Button data-testid="contracts-new" onClick={() => navigate("/contracts/new")}>
            New
          </Button>
        }
      />
      <div className="app-quick">
        <Button variant="secondary" onClick={dueSoon}>
          Notice due in the next 6 weeks
        </Button>
      </div>
      <FilterBar
        label="Filter contracts"
        role="search"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="quiet" data-testid="contracts-clear-filters" onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        {input("q", "contracts-search", "Search", "search")}
        {input("supplierId", "contracts-filter-supplierId", "Supplier")}
        {input("status", "contracts-filter-status", labelOf("status"))}
        {input("endDate.gte", "contracts-filter-endDate-min", `${labelOf("endDate")} from`)}
        {input("endDate.lte", "contracts-filter-endDate-max", `${labelOf("endDate")} to`)}
        {input("noticeBy.gte", "contracts-filter-noticeBy-min", `${labelOf("noticeBy")} from`)}
        {input("noticeBy.lte", "contracts-filter-noticeBy-max", `${labelOf("noticeBy")} to`)}
        {input("annualValue.gte", "contracts-filter-annualValue-min", `${labelOf("annualValue")} from`)}
        {input("annualValue.lte", "contracts-filter-annualValue-max", `${labelOf("annualValue")} to`)}
      </FilterBar>
      <div className="app-section">
        {query.isPending ? (
          <Busy />
        ) : query.isError ? (
          <ErrorAlert testId="contracts-alert">{errorMessage(query.error)}</ErrorAlert>
        ) : query.data.items.length === 0 && page === 1 ? (
          <div data-testid="contracts-empty">
            {filtered ? (
              <EmptyState
                title="No contracts match these filters"
                description="Change or clear the filters to see more."
                action={
                  <Button variant="secondary" onClick={clear}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState title="No contracts yet" description="Enter the first contract to start tracking notice dates." />
            )}
          </div>
        ) : (
          <>
            <DataTable path="contracts" caption="Contracts" columns={contractColumns} rows={query.data.items} />
            <ListPagination
              testId="contracts-pagination"
              page={page}
              pageCount={Math.ceil(query.data.total / PAGE_SIZE)}
              onPageChange={(p) => navigate(withQuery("/contracts", { ...applied, page: String(p) }))}
            />
          </>
        )}
      </div>
    </>
  );
}

/* ---------- form ---------- */

const TEXT_FIELDS = [
  "supplierId",
  "title",
  "annualValue",
  "startDate",
  "endDate",
  "noticeDays",
  "renewalMonths",
  "owner",
  "document",
  "notes",
] as const;
type DraftField = (typeof TEXT_FIELDS)[number];
type ContractDraft = Record<DraftField, string>;
const emptyContract = Object.fromEntries(TEXT_FIELDS.map((k) => [k, ""])) as ContractDraft;

type ContractFormState = {
  key: string;
  values: ContractDraft;
  errors: Record<string, string>;
  formError: string;
  start: (key: string, values: ContractDraft) => void;
  set: (field: DraftField, value: string) => void;
  fail: (errors: Record<string, string>, formError: string) => void;
};

/** The contract form's half-done values. */
const useContractForm = create<ContractFormState>((set) => ({
  key: "",
  values: emptyContract,
  errors: {},
  formError: "",
  start: (key, values) => set({ key, values, errors: {}, formError: "" }),
  set: (field, value) => set((s) => ({ values: { ...s.values, [field]: value } })),
  fail: (errors, formError) => set({ errors, formError }),
}));

function draftOf(c: Contract): ContractDraft {
  return {
    supplierId: c.supplierId,
    title: c.title,
    annualValue: String(c.annualValue),
    startDate: c.startDate,
    endDate: c.endDate,
    noticeDays: String(c.noticeDays),
    renewalMonths: String(c.renewalMonths),
    owner: c.owner,
    document: c.document ?? "",
    notes: c.notes ?? "",
  };
}

export function ContractForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const qc = useQueryClient();
  const { search } = useLocation();
  const presetSupplier = search.get("supplierId") ?? "";
  const existing = useQuery({
    queryKey: ["contracts", id],
    queryFn: () => api<Contract>("GET", `/contracts/${id}`),
    enabled: editing,
  });
  const suppliers = useQuery({
    queryKey: ["suppliers", "options"],
    queryFn: () => api<Page<Supplier>>("GET", "/suppliers?limit=1000"),
  });
  const form = useContractForm();
  const formKey = editing ? `edit:${id}` : `new:${presetSupplier}`;
  const [ready, setReady] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!editing) {
      useContractForm.getState().start(formKey, { ...emptyContract, supplierId: presetSupplier });
      setReady(true);
    } else if (existing.data) {
      useContractForm.getState().start(formKey, draftOf(existing.data));
      setReady(true);
    }
  }, [editing, formKey, presetSupplier, existing.data]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing ? api<Contract>("PATCH", `/contracts/${id}`, body) : api<Contract>("POST", "/contracts", body),
    onSuccess: (saved) => {
      qc.setQueryData(["contracts", saved.id], saved);
      void qc.invalidateQueries({ queryKey: ["contracts"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      navigate(`/contracts/${saved.id}`);
    },
    onError: (error) => {
      const fields = error instanceof ApiError && error.fields ? error.fields : {};
      form.fail(fields, errorMessage(error));
    },
  });

  if (editing && existing.isError) return <ErrorAlert testId="contracts-alert">{errorMessage(existing.error)}</ErrorAlert>;
  if (!ready || form.key !== formKey) return <Busy />;

  const v = form.values;
  const err = form.errors;

  async function chooseFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      form.fail({ ...form.errors, document: "The signed copy must be a PDF" }, "");
      e.target.value = "";
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadFile(file);
      form.set("document", uploaded.id);
      const { document: _drop, ...rest } = useContractForm.getState().errors;
      form.fail(rest, "");
    } catch (error) {
      form.fail({ ...form.errors, document: errorMessage(error) }, "");
    } finally {
      setUploading(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const optional = (s: string) => (s.trim() === "" ? (editing ? null : undefined) : s);
    const body: Record<string, unknown> = {
      supplierId: v.supplierId === "" ? undefined : v.supplierId,
      title: v.title === "" ? undefined : v.title,
      annualValue: toNumber(v.annualValue),
      startDate: v.startDate.trim() === "" ? undefined : v.startDate.trim(),
      endDate: v.endDate.trim() === "" ? undefined : v.endDate.trim(),
      noticeDays: toNumber(v.noticeDays),
      renewalMonths: toNumber(v.renewalMonths),
      owner: v.owner.trim() === "" ? undefined : v.owner.trim(),
      document: optional(v.document),
      notes: optional(v.notes),
    };
    let errors: Record<string, string> = {};
    if (editing) {
      // Every field the edit form shows is required except document and notes.
      for (const k of ["supplierId", "title", "annualValue", "startDate", "endDate", "noticeDays", "renewalMonths", "owner"]) {
        if (body[k] === undefined) errors[k] = `${k === "supplierId" ? "Supplier" : labelOf(k)} is required`;
      }
      const r = check(contractUpdateSchema, body);
      if (!r.ok) errors = { ...r.errors, ...errors };
      else if (typeof body.startDate === "string" && typeof body.endDate === "string" && body.endDate <= body.startDate) {
        errors.endDate = END_AFTER_START;
      }
    } else {
      const r = check(contractCreateSchema, body);
      if (!r.ok) errors = r.errors;
    }
    if (Object.keys(errors).length > 0) {
      form.fail(errors, "");
      return;
    }
    form.fail({}, "");
    save.mutate(body);
  }

  const text = (name: DraftField, opts: { type?: string; hint?: string; placeholder?: string } = {}) => (
    <TextField
      id={`contracts-field-${name}`}
      data-testid={`contracts-field-${name}`}
      label={labelOf(name)}
      type={opts.type ?? "text"}
      inputMode={opts.type ? undefined : undefined}
      hint={opts.hint}
      placeholder={opts.placeholder}
      value={v[name]}
      error={err[name]}
      onChange={(e) => form.set(name, e.target.value)}
    />
  );

  return (
    <>
      <PageHeader
        title={editing ? `Edit ${existing.data?.reference ?? "contract"}` : "New contract"}
        description={editing ? existing.data?.title : "Enter the contract; it stays a draft until activated."}
      />
      <Form
        noValidate
        onSubmit={submit}
        busy={save.isPending}
        error={form.formError ? <span data-testid="contracts-form-error">{form.formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid="contracts-submit" disabled={save.isPending || uploading}>
              {editing ? "Save" : "Create"}
            </Button>
            <Button type="button" variant="quiet" onClick={() => navigate(editing ? `/contracts/${id}` : "/contracts")}>
              Cancel
            </Button>
          </>
        }
      >
        {editing && existing.data ? (
          <div className="pf-field">
            <span className="pf-label">{labelOf("reference")}</span>
            <span id="contracts-field-reference" data-testid="contracts-field-reference">
              {existing.data.reference}
            </span>
          </div>
        ) : null}
        <SelectField
          id="contracts-field-supplierId"
          data-testid="contracts-field-supplierId"
          label="Supplier"
          value={v.supplierId}
          error={err.supplierId}
          onChange={(e) => form.set("supplierId", e.target.value)}
        >
          <option value=""></option>
          {(suppliers.data?.items ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          {v.supplierId && suppliers.data && !suppliers.data.items.some((s) => s.id === v.supplierId) ? (
            <option value={v.supplierId}>{existing.data?.supplierName ?? v.supplierId}</option>
          ) : null}
        </SelectField>
        {text("title")}
        {text("annualValue", { hint: "Euros a year, e.g. 1200.50" })}
        {text("startDate", { placeholder: "YYYY-MM-DD" })}
        {text("endDate", { placeholder: "YYYY-MM-DD" })}
        {text("noticeDays", { hint: "0 to 365; 60 when left empty" })}
        {text("renewalMonths", { hint: "1 to 60; 12 when left empty" })}
        {text("owner", { type: "email" })}
        <TextField
          id="contracts-field-document"
          data-testid="contracts-field-document"
          label={labelOf("document")}
          type="file"
          accept="application/pdf,.pdf"
          hint={uploading ? "Uploading…" : "The signed contract, as a PDF"}
          error={err.document}
          onChange={chooseFile}
        />
        {v.document ? (
          <p data-testid="contracts-field-document-current">
            Attached: <FileLink id={v.document} />{" "}
            <Button type="button" variant="quiet" onClick={() => form.set("document", "")}>
              Remove
            </Button>
          </p>
        ) : null}
        <TextArea
          id="contracts-field-notes"
          data-testid="contracts-field-notes"
          label={labelOf("notes")}
          rows={5}
          value={v.notes}
          error={err.notes}
          onChange={(e) => form.set("notes", e.target.value)}
        />
      </Form>
    </>
  );
}

/* ---------- detail ---------- */

const MOVES: { move: ContractMove; label: string }[] = [
  { move: "activate", label: "Activate" },
  { move: "renew", label: "Renew" },
  { move: "terminate", label: "Terminate" },
  { move: "expire", label: "Expire" },
];

export function ContractDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState("");
  const contract = useQuery({ queryKey: ["contracts", id], queryFn: () => api<Contract>("GET", `/contracts/${id}`) });

  const move = useMutation({
    mutationFn: (m: ContractMove) => api<Contract>("POST", `/contracts/${id}/${m}`),
    onMutate: () => setActionError(""),
    onSuccess: (saved) => {
      qc.setQueryData(["contracts", id], saved);
      void qc.invalidateQueries({ queryKey: ["contracts", "list"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
    },
    onError: (error) => setActionError(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: () => api<null>("DELETE", `/contracts/${id}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["contracts", id] });
      void qc.invalidateQueries({ queryKey: ["contracts"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      navigate("/contracts");
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  if (contract.isPending) return <Busy />;
  if (contract.isError) return <ErrorAlert testId="contracts-alert">{errorMessage(contract.error)}</ErrorAlert>;
  const c = contract.data;

  return (
    <>
      <PageHeader
        eyebrow={c.reference}
        title={c.title}
        description={
          <>
            <Badge tone={statusTone[c.status]}>{c.status}</Badge> Give notice by {c.noticeBy}
          </>
        }
        actions={
          <>
            <Button variant="secondary" data-testid="contracts-edit" onClick={() => navigate(`/contracts/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid="contracts-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {actionError ? <ErrorAlert testId="contracts-alert">{actionError}</ErrorAlert> : null}
      <div className="app-actions">
        {MOVES.map(({ move: m, label }) => (
          <Button
            key={m}
            variant="secondary"
            data-testid={`contracts-action-${m}`}
            disabled={move.isPending}
            onClick={() => move.mutate(m)}
          >
            {label}
          </Button>
        ))}
      </div>
      <DescriptionList
        data-testid="contracts-detail"
        items={[
          { label: "Id", value: c.id },
          { label: "Supplier", value: <Link to={`/suppliers/${c.supplierId}`}>{c.supplierName}</Link> },
          { label: labelOf("title"), value: c.title },
          { label: labelOf("annualValue"), value: show(c.annualValue) },
          { label: labelOf("startDate"), value: c.startDate },
          { label: labelOf("endDate"), value: c.endDate },
          { label: labelOf("noticeDays"), value: show(c.noticeDays) },
          { label: labelOf("renewalMonths"), value: show(c.renewalMonths) },
          { label: labelOf("owner"), value: c.owner },
          { label: labelOf("document"), value: <FileLink id={c.document} /> },
          { label: labelOf("notes"), value: <span style={{ whiteSpace: "pre-wrap" }} dir="auto">{show(c.notes)}</span> },
          { label: labelOf("reference"), value: c.reference },
          { label: labelOf("noticeBy"), value: c.noticeBy },
          { label: labelOf("status"), value: c.status },
        ]}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete ${c.reference}?`}
        description="Only a draft can be deleted."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmButtonProps={{ "data-testid": "contracts-confirm-delete" }}
        onConfirm={() => {
          setConfirming(false);
          setActionError("");
          remove.mutate();
        }}
      />
    </>
  );
}
