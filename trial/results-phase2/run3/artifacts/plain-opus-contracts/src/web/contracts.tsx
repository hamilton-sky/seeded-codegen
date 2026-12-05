import { useEffect, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import {
  Button,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  Pagination,
  SelectField,
  TextArea,
  TextField,
} from "panel-frame-ui";
import {
  END_AFTER_START,
  contractCreateSchema,
  contractMoves,
  contractStatuses,
  contractUpdateSchema,
  type Contract,
  type ContractMove,
} from "../shared/contracts.ts";
import { addDays, isIsoDate, today } from "../shared/dates.ts";
import { ApiError, api, errorMessage } from "./api.ts";
import { DataTable, ErrorAlert, Loading, check, labelOf, numberFrom, show } from "./common.tsx";
import { DocumentLink, StatusBadge, contractColumns } from "./contract-columns.tsx";
import { DeleteButton } from "./delete-button.tsx";
import { createDraftStore } from "./drafts.ts";
import { Link, navigate, useLocation } from "./router.tsx";

const P = "contracts";
const PAGE_SIZE = 10;
const NOTICE_WINDOW_DAYS = 42;

/* ---------------------------------------------------------------- list */

const filterKeys = [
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
type FilterKey = (typeof filterKeys)[number];
type Filters = Record<FilterKey, string>;

const noFilters = Object.fromEntries(filterKeys.map((k) => [k, ""])) as Filters;

function filtersFrom(search: URLSearchParams): Filters {
  return Object.fromEntries(filterKeys.map((k) => [k, search.get(k) ?? ""])) as Filters;
}

/** The filter form as typed but not yet applied. */
const useFilterDraft = create<{
  draft: Filters;
  setField: (key: FilterKey, value: string) => void;
  reset: (filters: Filters) => void;
}>((set) => ({
  draft: noFilters,
  setField: (key, value) => set((s) => ({ draft: { ...s.draft, [key]: value } })),
  reset: (filters) => set({ draft: filters }),
}));

const rangeFilters: { field: string; type: "date" | "number" }[] = [
  { field: "endDate", type: "date" },
  { field: "noticeBy", type: "date" },
  { field: "annualValue", type: "number" },
];

export function ContractsList() {
  const { search } = useLocation();
  const searchKey = search.toString();
  const applied = filtersFrom(search);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const draft = useFilterDraft((s) => s.draft);
  const setField = useFilterDraft((s) => s.setField);
  const reset = useFilterDraft((s) => s.reset);
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: api.suppliers });

  useEffect(() => {
    reset(filtersFrom(new URLSearchParams(searchKey)));
  }, [searchKey, reset]);

  const params = new URLSearchParams();
  for (const k of filterKeys) if (applied[k].trim()) params.set(k, applied[k].trim());
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const query = useQuery({
    queryKey: ["contracts", "list", params.toString()],
    queryFn: () => api.contracts(params),
    placeholderData: keepPreviousData,
  });

  const filtering = filterKeys.some((k) => applied[k].trim() !== "");

  function go(filters: Filters, toPage = 1) {
    const next = new URLSearchParams();
    for (const k of filterKeys) if (filters[k].trim()) next.set(k, filters[k].trim());
    if (toPage > 1) next.set("page", String(toPage));
    const qs = next.toString();
    navigate(qs ? `/contracts?${qs}` : "/contracts");
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    const filters = { ...draft };
    // A supplier typed by name is looked up to its id.
    const typed = filters.supplierId.trim().toLowerCase();
    const match = suppliers.data?.find((s) => s.name.toLowerCase() === typed);
    if (match) filters.supplierId = match.id;
    go(filters);
  }

  function noticeSoon() {
    const from = today();
    go({ ...noFilters, status: "active", "noticeBy.gte": from, "noticeBy.lte": addDays(from, NOTICE_WINDOW_DAYS) });
  }

  const textFilter = (key: FilterKey, testId: string, label: string, extra: Record<string, string> = {}) => (
    <TextField
      key={key}
      id={testId}
      data-testid={testId}
      label={label}
      type="text"
      value={draft[key]}
      onChange={(e) => setField(key, e.target.value)}
      {...extra}
    />
  );

  return (
    <div className="app-stack">
      <PageHeader
        title="Contracts"
        description="Soonest end first. Give notice by the date in the Notice by column, or the contract renews."
        actions={
          <div className="app-actions">
            <Button variant="secondary" onClick={noticeSoon}>
              Notice due in 6 weeks
            </Button>
            <Button data-testid={`${P}-new`} onClick={() => navigate("/contracts/new")}>
              New
            </Button>
          </div>
        }
      />
      <FilterBar
        label="Find contracts"
        role="search"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="quiet" data-testid={`${P}-clear-filters`} onClick={() => go(noFilters)}>
              Clear
            </Button>
          </>
        }
      >
        <TextField
          id={`${P}-search`}
          data-testid={`${P}-search`}
          label="Search"
          type="search"
          placeholder="Words in title or notes"
          value={draft.q}
          onChange={(e) => setField("q", e.target.value)}
        />
        {textFilter("supplierId", `${P}-filter-supplierId`, "Supplier", { list: "contracts-supplier-options" })}
        <datalist id="contracts-supplier-options">
          {suppliers.data?.map((s) => <option key={s.id} value={s.name} />)}
        </datalist>
        {textFilter("status", `${P}-filter-status`, "Status", { list: "contracts-status-options" })}
        <datalist id="contracts-status-options">
          {contractStatuses.map((s) => <option key={s} value={s} />)}
        </datalist>
        {rangeFilters.flatMap(({ field, type }) => [
          textFilter(`${field}.gte` as FilterKey, `${P}-filter-${field}-min`, `${labelOf(field)} from`, {
            placeholder: type === "date" ? "YYYY-MM-DD" : "0",
          }),
          textFilter(`${field}.lte` as FilterKey, `${P}-filter-${field}-max`, `${labelOf(field)} to`, {
            placeholder: type === "date" ? "YYYY-MM-DD" : "",
          }),
        ])}
      </FilterBar>

      {query.isPending ? (
        <Loading label="Loading contracts" />
      ) : query.isError ? (
        <ErrorAlert testId={`${P}-alert`} message={errorMessage(query.error)} />
      ) : query.data.items.length === 0 && query.data.total === 0 ? (
        <div data-testid={`${P}-empty`}>
          {filtering ? (
            <EmptyState
              title="No contracts match these filters"
              action={<Button onClick={() => go(noFilters)}>Clear filters</Button>}
            />
          ) : (
            <EmptyState
              title="No contracts yet"
              action={<Button onClick={() => navigate("/contracts/new")}>Enter a contract</Button>}
            />
          )}
        </div>
      ) : (
        <>
          <p className="app-muted">
            {query.data.total} contract{query.data.total === 1 ? "" : "s"}
          </p>
          <DataTable path={P} caption="Contracts" columns={contractColumns} rows={query.data.items} />
          <div data-testid={`${P}-pagination`}>
            <Pagination
              page={page}
              pageCount={Math.max(1, Math.ceil(query.data.total / PAGE_SIZE))}
              onPageChange={(p) => go(applied, p)}
            />
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- detail */

const moveLabels: Record<ContractMove, string> = {
  activate: "Activate",
  renew: "Renew",
  terminate: "Terminate",
  expire: "Expire",
};

export function ContractDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["contracts", id], queryFn: () => api.contract(id) });
  const [alert, setAlert] = useState<string | null>(null);

  const refreshLists = () => {
    void qc.invalidateQueries({ queryKey: ["contracts", "list"] });
    void qc.invalidateQueries({ queryKey: ["suppliers"] });
  };

  const move = useMutation({
    mutationFn: (m: ContractMove) => api.moveContract(id, m),
    onMutate: () => setAlert(null),
    onSuccess: (c) => {
      qc.setQueryData(["contracts", id], c);
      refreshLists();
    },
    onError: (error) => setAlert(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteContract(id),
    onMutate: () => setAlert(null),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["contracts", id] });
      refreshLists();
      navigate("/contracts");
    },
    onError: (error) => setAlert(errorMessage(error)),
  });

  if (query.isPending) return <Loading label="Loading contract" />;
  if (query.isError) return <ErrorAlert testId={`${P}-alert`} message={errorMessage(query.error)} />;
  const c = query.data;
  const final = c.status === "terminated" || c.status === "expired";

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/contracts">Contracts</Link>}
        title={c.title}
        description={
          <>
            {c.reference} · <StatusBadge status={c.status} /> · give notice by {c.noticeBy}
          </>
        }
        actions={
          <div className="app-actions">
            {!final ? (
              <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/contracts/${id}/edit`)}>
                Edit
              </Button>
            ) : null}
            <DeleteButton
              path={P}
              title={`Delete ${c.reference}?`}
              busy={remove.isPending}
              onConfirm={() => remove.mutate()}
            />
          </div>
        }
      />
      {alert ? <ErrorAlert testId={`${P}-alert`} message={alert} /> : null}
      <div className="app-actions" role="group" aria-label="Contract moves">
        {contractMoves.map((m) => (
          <Button
            key={m}
            variant={m === "terminate" ? "danger" : "secondary"}
            data-testid={`${P}-action-${m}`}
            disabled={move.isPending}
            onClick={() => move.mutate(m)}
          >
            {moveLabels[m]}
          </Button>
        ))}
      </div>
      <DescriptionList
        data-testid={`${P}-detail`}
        items={[
          { label: "Id", value: c.id },
          { label: "Supplier", value: <Link to={`/suppliers/${c.supplierId}`}>{c.supplierName}</Link> },
          { label: "Title", value: c.title },
          { label: "Annual value", value: show(c.annualValue) },
          { label: "Start date", value: c.startDate },
          { label: "End date", value: c.endDate },
          { label: "Notice days", value: show(c.noticeDays) },
          { label: "Renewal months", value: show(c.renewalMonths) },
          { label: "Owner", value: c.owner },
          { label: "Document", value: <DocumentLink id={c.document} /> },
          { label: "Notes", value: <span className="app-notes">{show(c.notes)}</span> },
          { label: "Reference", value: c.reference },
          { label: "Notice by", value: c.noticeBy },
          { label: "Status", value: c.status },
        ]}
      />
    </div>
  );
}

/* ---------------------------------------------------------------- form */

type ContractValues = {
  supplierId: string;
  title: string;
  annualValue: string;
  startDate: string;
  endDate: string;
  noticeDays: string;
  renewalMonths: string;
  owner: string;
  document: string;
  documentName: string;
  notes: string;
};

const emptyContract: ContractValues = {
  supplierId: "",
  title: "",
  annualValue: "",
  startDate: "",
  endDate: "",
  noticeDays: "",
  renewalMonths: "",
  owner: "",
  document: "",
  documentName: "",
  notes: "",
};

function valuesOf(c: Contract): ContractValues {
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
    documentName: c.document ? "Signed PDF" : "",
    notes: c.notes ?? "",
  };
}

const useContractDrafts = createDraftStore<ContractValues>();

function looksLikePdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

export function ContractForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const { search } = useLocation();
  const key = id ?? "new";
  const existing = useQuery({ queryKey: ["contracts", id], queryFn: () => api.contract(id!), enabled: !!id });
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: api.suppliers });
  const draft = useContractDrafts((s) => s.drafts[key]);
  const setDraft = useContractDrafts((s) => s.setDraft);
  const clearDraft = useContractDrafts((s) => s.clearDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api.updateContract(id, body) : api.createContract(body)),
    onSuccess: (saved) => {
      clearDraft(key);
      qc.setQueryData(["contracts", saved.id], saved);
      void qc.invalidateQueries({ queryKey: ["contracts", "list"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      navigate(`/contracts/${saved.id}`);
    },
    onError: (error) => {
      setFormError(errorMessage(error));
      if (error instanceof ApiError) setErrors(error.fields);
    },
  });

  if (id && existing.isPending) return <Loading label="Loading contract" />;
  if (id && existing.isError) return <ErrorAlert testId={`${P}-alert`} message={errorMessage(existing.error)} />;

  const values =
    draft ??
    (id && existing.data ? valuesOf(existing.data) : { ...emptyContract, supplierId: search.get("supplierId") ?? "" });
  const set = (patch: Partial<ContractValues>) => setDraft(key, { ...values, ...patch });

  async function choose(file: File | undefined) {
    if (!file) return;
    if (!looksLikePdf(file)) {
      setErrors((e) => ({ ...e, document: "The signed contract must be a PDF" }));
      set({ document: "", documentName: "" });
      return;
    }
    setUploading(true);
    try {
      const uploaded = await api.upload(file);
      setErrors(({ document: _dropped, ...rest }) => rest);
      const latest = useContractDrafts.getState().drafts[key] ?? values;
      setDraft(key, { ...latest, document: uploaded.id, documentName: uploaded.filename });
    } catch (error) {
      setErrors((e) => ({ ...e, document: errorMessage(error) }));
    } finally {
      setUploading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (errors.document && !values.document) return;
    const body = {
      supplierId: values.supplierId,
      title: values.title,
      annualValue: numberFrom(values.annualValue),
      startDate: values.startDate.trim(),
      endDate: values.endDate.trim(),
      noticeDays: numberFrom(values.noticeDays),
      renewalMonths: numberFrom(values.renewalMonths),
      owner: values.owner.trim(),
      document: values.document || null,
      notes: values.notes === "" ? null : values.notes,
    };
    const result = check(id ? contractUpdateSchema : contractCreateSchema, body);
    const fields = result.ok ? {} : { ...result.fields };
    if (id && !fields.startDate && !fields.endDate && isIsoDate(body.startDate) && isIsoDate(body.endDate)) {
      if (body.endDate <= body.startDate) fields.endDate = END_AFTER_START;
    }
    if (Object.keys(fields).length) {
      setErrors(fields);
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  const text = (field: keyof ContractValues, opts: { type?: string; placeholder?: string; required?: boolean } = {}) => (
    <TextField
      id={`${P}-field-${field}`}
      data-testid={`${P}-field-${field}`}
      label={labelOf(field)}
      type={opts.type ?? "text"}
      placeholder={opts.placeholder}
      required={opts.required}
      value={values[field]}
      error={errors[field]}
      onChange={(e) => set({ [field]: e.target.value })}
    />
  );

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/contracts">Contracts</Link>}
        title={id ? `Edit ${existing.data?.reference ?? "contract"}` : "New contract"}
        description={id ? undefined : "The reference is given when the contract is created."}
      />
      <Form
        noValidate
        onSubmit={submit}
        busy={save.isPending}
        error={formError ? <span data-testid={`${P}-form-error`}>{formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending || uploading}>
              {id ? "Save" : "Create"}
            </Button>
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                clearDraft(key);
                navigate(id ? `/contracts/${id}` : "/contracts");
              }}
            >
              Cancel
            </Button>
          </>
        }
      >
        {id && existing.data ? (
          <div className="pf-field">
            <span className="pf-field-label">Reference</span>
            <span id={`${P}-field-reference`} data-testid={`${P}-field-reference`}>
              {existing.data.reference}
            </span>
          </div>
        ) : null}
        <SelectField
          id={`${P}-field-supplierId`}
          data-testid={`${P}-field-supplierId`}
          label="Supplier"
          required
          value={values.supplierId}
          error={errors.supplierId}
          onChange={(e) => set({ supplierId: e.target.value })}
        >
          <option value=""></option>
          {suppliers.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          {values.supplierId && suppliers.data && !suppliers.data.some((s) => s.id === values.supplierId) ? (
            <option value={values.supplierId}>{values.supplierId}</option>
          ) : null}
        </SelectField>
        {text("title", { required: true })}
        {text("annualValue", { placeholder: "Euros, e.g. 1200.50", required: true })}
        {text("startDate", { placeholder: "YYYY-MM-DD", required: true })}
        {text("endDate", { placeholder: "YYYY-MM-DD", required: true })}
        {text("noticeDays", { placeholder: "60" })}
        {text("renewalMonths", { placeholder: "12" })}
        {text("owner", { type: "email", placeholder: "colleague@example.com", required: true })}
        <div aria-busy={uploading || undefined}>
          <TextField
            id={`${P}-field-document`}
            data-testid={`${P}-field-document`}
            label="Document"
            type="file"
            accept="application/pdf,.pdf"
            hint="The signed contract, as a PDF."
            error={errors.document}
            onChange={(e) => void choose(e.target.files?.[0])}
          />
          {values.document ? (
            <p className="app-actions">
              <a
                href={`/files/${values.document}`}
                target="_blank"
                rel="noreferrer"
                data-testid={`${P}-field-document-current`}
              >
                {values.documentName || "Signed PDF"}
              </a>
              <Button type="button" variant="quiet" onClick={() => set({ document: "", documentName: "" })}>
                Remove
              </Button>
            </p>
          ) : null}
        </div>
        <TextArea
          id={`${P}-field-notes`}
          data-testid={`${P}-field-notes`}
          label="Notes"
          rows={5}
          value={values.notes}
          error={errors.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </Form>
    </div>
  );
}
