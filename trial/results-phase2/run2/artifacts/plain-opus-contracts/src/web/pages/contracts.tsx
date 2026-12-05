import { useEffect, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import {
  Button,
  ConfirmDialog,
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
  contractCreateSchema,
  contractStatuses,
  fieldErrors,
  type Contract,
  type ContractMove,
  type ContractPage,
} from "../../shared/contracts.ts";
import { addDays, today } from "../../shared/dates.ts";
import { api, ApiError, labelOf, messageOf, numberFromText, queryClient, uploadFile } from "../api.ts";
import { Actions, DataTable, ErrorAlert, Loading } from "../components.tsx";
import { navigate, useLocation } from "../router.tsx";
import { contractColumns, DocumentLink, StatusBadge } from "./contractColumns.tsx";
import { useSuppliers } from "./suppliers.tsx";

const P = "contracts";
const PAGE_SIZE = 10;
const NOTICE_WINDOW_DAYS = 28;

/* ---------- list ---------- */

/** Each filter control and the query parameter it sets. */
const filterParams = {
  q: "q",
  supplierId: "supplierId",
  status: "status",
  "endDate-min": "endDate.gte",
  "endDate-max": "endDate.lte",
  "noticeBy-min": "noticeBy.gte",
  "noticeBy-max": "noticeBy.lte",
  "annualValue-min": "annualValue.gte",
  "annualValue-max": "annualValue.lte",
} as const;
type FilterKey = keyof typeof filterParams;
type Filters = Record<FilterKey, string>;
const noFilters = Object.fromEntries(Object.keys(filterParams).map((k) => [k, ""])) as Filters;

function filtersFrom(search: URLSearchParams): Filters {
  const f = { ...noFilters };
  for (const [key, param] of Object.entries(filterParams) as [FilterKey, string][]) f[key] = search.get(param) ?? "";
  return f;
}

function urlFor(filters: Filters, page = 1): string {
  const params = new URLSearchParams();
  for (const [key, param] of Object.entries(filterParams) as [FilterKey, string][]) {
    const v = filters[key].trim();
    if (v) params.set(param, v);
  }
  if (page > 1) params.set("page", String(page));
  const s = params.toString();
  return `/${P}${s ? `?${s}` : ""}`;
}

/** The filter form's typed-but-not-applied values. */
const useFilterDraft = create<{ draft: Filters; set: (key: FilterKey, value: string) => void; replace: (f: Filters) => void }>(
  (set) => ({
    draft: noFilters,
    set: (key, value) => set((s) => ({ draft: { ...s.draft, [key]: value } })),
    replace: (draft) => set({ draft }),
  }),
);

export function ContractList() {
  const { search } = useLocation();
  const searchKey = search.toString();
  const applied = filtersFrom(search);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const { draft, set, replace } = useFilterDraft();
  const suppliers = useSuppliers();

  useEffect(() => {
    replace(filtersFrom(new URLSearchParams(searchKey)));
  }, [searchKey, replace]);

  const query = new URLSearchParams();
  for (const [key, param] of Object.entries(filterParams) as [FilterKey, string][]) {
    if (applied[key].trim()) query.set(param, applied[key].trim());
  }
  query.set("limit", String(PAGE_SIZE));
  query.set("offset", String((page - 1) * PAGE_SIZE));
  const list = useQuery({
    queryKey: [P, "list", query.toString()],
    queryFn: () => api<ContractPage>("GET", `/${P}?${query.toString()}`),
    placeholderData: keepPreviousData,
  });

  const filtered = Object.values(applied).some((v) => v.trim() !== "");
  const pageCount = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;

  function apply(event: FormEvent) {
    event.preventDefault();
    navigate(urlFor(draft));
  }
  function clear() {
    replace(noFilters);
    navigate(urlFor(noFilters));
  }
  function noticeSoon() {
    const f = { ...noFilters, status: "active", "noticeBy-min": today(), "noticeBy-max": addDays(today(), NOTICE_WINDOW_DAYS) };
    replace(f);
    navigate(urlFor(f));
  }

  const text = (key: FilterKey, label: string, extra: Record<string, string> = {}) => (
    <TextField
      id={`${P}-filter-${key}`}
      data-testid={`${P}-filter-${key}`}
      label={label}
      type="text"
      value={draft[key]}
      onChange={(e) => set(key, e.target.value)}
      {...extra}
    />
  );

  return (
    <>
      <PageHeader
        title="Contracts"
        description="Soonest end first. Notice by is the last day we can give notice before a contract renews."
        actions={
          <>
            <Button variant="secondary" onClick={noticeSoon}>
              Notice due in {NOTICE_WINDOW_DAYS} days
            </Button>
            <Button data-testid={`${P}-new`} onClick={() => navigate(`/${P}/new`)}>
              New
            </Button>
          </>
        }
      />
      <FilterBar
        label="Filter contracts"
        role="search"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="quiet" data-testid={`${P}-clear-filters`} onClick={clear}>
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
          onChange={(e) => set("q", e.target.value)}
        />
        {text("supplierId", "Supplier", { list: "contracts-supplier-options", placeholder: "Supplier id" })}
        <datalist id="contracts-supplier-options">
          {suppliers.data?.map((s) => (
            <option key={s.id} value={s.id} label={s.name} />
          ))}
        </datalist>
        {text("status", "Status", { list: "contracts-status-options" })}
        <datalist id="contracts-status-options">
          {contractStatuses.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        {text("endDate-min", "End date from", { placeholder: "YYYY-MM-DD" })}
        {text("endDate-max", "End date to", { placeholder: "YYYY-MM-DD" })}
        {text("noticeBy-min", "Notice by from", { placeholder: "YYYY-MM-DD" })}
        {text("noticeBy-max", "Notice by to", { placeholder: "YYYY-MM-DD" })}
        {text("annualValue-min", "Annual value from")}
        {text("annualValue-max", "Annual value to")}
      </FilterBar>

      {list.isPending || suppliers.isPending ? (
        <Loading />
      ) : list.error ? (
        <ErrorAlert testId={`${P}-alert`} error={list.error} />
      ) : list.data.items.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          {filtered ? (
            <EmptyState
              title="No contracts match these filters"
              description="Change the filters or clear them to see every contract."
              action={
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState title="No contracts yet" description="Enter the first contract to start tracking its notice date." />
          )}
        </div>
      ) : (
        <>
          <DataTable path={P} caption="Contracts" rows={list.data.items} columns={contractColumns(suppliers.data)} />
          <div data-testid={`${P}-pagination`}>
            <Pagination page={page} pageCount={pageCount} onPageChange={(p) => navigate(urlFor(applied, p))} />
          </div>
          <p className="app-muted">{list.data.total} contract(s)</p>
        </>
      )}
    </>
  );
}

/* ---------- form ---------- */

const formFields = [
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
type FormField = (typeof formFields)[number];
type ContractDraft = Record<FormField, string>;
const emptyDraft = Object.fromEntries(formFields.map((f) => [f, ""])) as ContractDraft;

const useNewContractDraft = create<{ draft: ContractDraft; set: (d: ContractDraft) => void; clear: () => void }>((set) => ({
  draft: emptyDraft,
  set: (draft) => set({ draft }),
  clear: () => set({ draft: emptyDraft }),
}));

export function ContractForm({ id }: { id?: string }) {
  const existing = useQuery({
    queryKey: [P, id],
    queryFn: () => api<Contract>("GET", `/${P}/${id}`),
    enabled: Boolean(id),
  });
  if (id && existing.isPending) return <Loading />;
  if (id && existing.error) return <ErrorAlert testId={`${P}-alert`} error={existing.error} />;
  const c = existing.data;
  const initial: ContractDraft | undefined = c
    ? {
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
      }
    : undefined;
  return <ContractFormBody id={id} initial={initial} reference={c?.reference} />;
}

function ContractFormBody({ id, initial, reference }: { id?: string; initial?: ContractDraft; reference?: string }) {
  const stored = useNewContractDraft();
  const { search } = useLocation();
  const [local, setLocal] = useState<ContractDraft>(initial ?? emptyDraft);
  const values = id ? local : stored.draft;
  const setValues = (v: ContractDraft) => (id ? setLocal(v) : stored.set(v));
  const suppliers = useSuppliers();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const [uploadName, setUploadName] = useState<string>();

  const presetSupplier = search.get("supplierId");
  useEffect(() => {
    if (!id && presetSupplier && !stored.draft.supplierId) stored.set({ ...stored.draft, supplierId: presetSupplier });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, presetSupplier]);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api<Contract>("PATCH", `/${P}/${id}`, body) : api<Contract>("POST", `/${P}`, body)),
    onSuccess: (saved) => {
      queryClient.setQueryData([P, saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: [P, "list"] });
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      void queryClient.invalidateQueries({ queryKey: ["supplier"] });
      void queryClient.invalidateQueries({ queryKey: ["supplier-contracts"] });
      if (!id) stored.clear();
      navigate(`/${P}/${saved.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 400) {
        setErrors(Object.fromEntries(Object.entries(err.fields).filter(([k]) => (formFields as readonly string[]).includes(k))));
      }
      setFormError(messageOf(err));
    },
  });

  function bodyOf(v: ContractDraft) {
    const body: Record<string, unknown> = {
      supplierId: v.supplierId || undefined,
      title: v.title,
      annualValue: numberFromText(v.annualValue),
      startDate: v.startDate || undefined,
      endDate: v.endDate || undefined,
      noticeDays: numberFromText(v.noticeDays),
      renewalMonths: numberFromText(v.renewalMonths),
      owner: v.owner,
      document: v.document || null,
      notes: v.notes.trim() ? v.notes : null,
    };
    for (const k of Object.keys(body)) if (body[k] === undefined && id) delete body[k];
    return body;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const body = bodyOf(values);
    const result = contractCreateSchema.safeParse({ ...(id ? initialBody() : {}), ...body });
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  function initialBody() {
    return initial ? bodyOf(initial) : {};
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setErrors((e) => ({ ...e, document: "" }));
    try {
      const up = await uploadFile(file);
      if (!up.isPdf) {
        setErrors((e) => ({ ...e, document: "The signed contract must be a PDF" }));
        return;
      }
      setUploadName(up.filename);
      setValues({ ...values, document: up.id });
    } catch (err) {
      setErrors((e) => ({ ...e, document: messageOf(err) }));
    } finally {
      setUploading(false);
    }
  }

  const change = (name: FormField) => (e: { target: { value: string } }) => setValues({ ...values, [name]: e.target.value });
  const fieldProps = (name: FormField) => ({
    id: `${P}-field-${name}`,
    "data-testid": `${P}-field-${name}`,
    label: name === "supplierId" ? "Supplier" : labelOf(name),
    value: values[name],
    error: errors[name] || undefined,
    onChange: change(name),
  });

  return (
    <>
      <PageHeader title={id ? "Edit contract" : "New contract"} />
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
            <Button type="button" variant="quiet" onClick={() => navigate(id ? `/${P}/${id}` : `/${P}`)}>
              Cancel
            </Button>
          </>
        }
      >
        {id && reference ? (
          <div className="pf-field">
            <span className="pf-field-label">Reference</span>
            <div id={`${P}-field-reference`} data-testid={`${P}-field-reference`}>
              {reference}
            </div>
          </div>
        ) : null}
        <SelectField {...fieldProps("supplierId")}>
          <option value=""></option>
          {suppliers.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <TextField {...fieldProps("title")} type="text" hint="3 to 120 characters" />
        <TextField {...fieldProps("annualValue")} type="text" inputMode="decimal" hint="Euros a year, e.g. 1200.50" />
        <TextField {...fieldProps("startDate")} type="date" />
        <TextField {...fieldProps("endDate")} type="date" />
        <TextField {...fieldProps("noticeDays")} type="text" inputMode="numeric" placeholder="60" hint="0 to 365; 60 when left empty" />
        <TextField {...fieldProps("renewalMonths")} type="text" inputMode="numeric" placeholder="12" hint="1 to 60; 12 when left empty" />
        <TextField {...fieldProps("owner")} type="email" hint="The colleague who looks after it" />
        <div>
          <TextField
            id={`${P}-field-document`}
            data-testid={`${P}-field-document`}
            label="Document"
            type="file"
            accept="application/pdf,.pdf"
            hint={uploading ? "Uploading…" : "The signed contract, as a PDF"}
            error={errors.document || undefined}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          {values.document ? (
            <div className="app-file-current">
              <a data-testid={`${P}-field-document-current`} href={`/files/${values.document}`} target="_blank" rel="noreferrer">
                {uploadName ?? "Signed contract (PDF)"}
              </a>{" "}
              <Button type="button" variant="quiet" onClick={() => setValues({ ...values, document: "" })}>
                Remove
              </Button>
            </div>
          ) : null}
        </div>
        <TextArea {...fieldProps("notes")} rows={5} hint="Up to 5000 characters" />
      </Form>
    </>
  );
}

/* ---------- detail ---------- */

const moveLabels: Record<ContractMove, string> = {
  activate: "Activate",
  renew: "Renew",
  terminate: "Terminate",
  expire: "Expire",
};

export function ContractDetail({ id }: { id: string }) {
  const { data, isPending, error } = useQuery({
    queryKey: [P, id],
    queryFn: () => api<Contract>("GET", `/${P}/${id}`),
  });
  const suppliers = useSuppliers();
  const [confirming, setConfirming] = useState(false);
  const [alert, setAlert] = useState<unknown>(null);

  const refreshLists = () => {
    void queryClient.invalidateQueries({ queryKey: [P, "list"] });
    void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
    void queryClient.invalidateQueries({ queryKey: ["supplier"] });
    void queryClient.invalidateQueries({ queryKey: ["supplier-contracts"] });
  };

  const move = useMutation({
    mutationFn: (action: ContractMove) => api<Contract>("POST", `/${P}/${id}/${action}`),
    onMutate: () => setAlert(null),
    onSuccess: (row) => {
      queryClient.setQueryData([P, id], row);
      refreshLists();
    },
    onError: (err) => setAlert(err),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${id}`),
    onSuccess: () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: [P, id] });
      refreshLists();
      navigate(`/${P}`);
    },
    onError: (err) => {
      setConfirming(false);
      setAlert(err);
    },
  });

  if (isPending || suppliers.isPending) return <Loading />;
  if (error) return <ErrorAlert testId={`${P}-alert`} error={error} />;

  const supplier = suppliers.data?.find((s) => s.id === data.supplierId);
  const daysLeft = Math.round((Date.parse(data.noticeBy) - Date.parse(today())) / 86_400_000);

  return (
    <>
      <PageHeader
        eyebrow={data.reference}
        title={data.title}
        description={
          data.status === "active"
            ? daysLeft >= 0
              ? `Notice must be given by ${data.noticeBy} (${daysLeft} day(s) left).`
              : `The last notice day, ${data.noticeBy}, has passed: the contract renews.`
            : undefined
        }
        actions={<StatusBadge status={data.status} />}
      />
      <ErrorAlert testId={`${P}-alert`} error={alert} />
      <DescriptionList
        data-testid={`${P}-detail`}
        items={[
          { label: "Id", value: data.id },
          { label: "Supplier", value: supplier?.name ?? "" },
          { label: "Title", value: data.title },
          { label: labelOf("annualValue"), value: String(data.annualValue) },
          { label: labelOf("startDate"), value: data.startDate },
          { label: labelOf("endDate"), value: data.endDate },
          { label: labelOf("noticeDays"), value: String(data.noticeDays) },
          { label: labelOf("renewalMonths"), value: String(data.renewalMonths) },
          { label: "Owner", value: data.owner },
          { label: "Document", value: <DocumentLink id={data.document} /> },
          { label: "Notes", value: <span style={{ whiteSpace: "pre-wrap" }}>{data.notes ?? ""}</span> },
          { label: "Reference", value: data.reference },
          { label: labelOf("noticeBy"), value: data.noticeBy },
          { label: "Status", value: data.status },
        ]}
      />
      <Actions>
        {(Object.keys(moveLabels) as ContractMove[]).map((action) => (
          <Button
            key={action}
            variant={action === "terminate" ? "danger" : "secondary"}
            data-testid={`${P}-action-${action}`}
            disabled={move.isPending}
            onClick={() => move.mutate(action)}
          >
            {moveLabels[action]}
          </Button>
        ))}
      </Actions>
      <Actions>
        <Button data-testid={`${P}-edit`} variant="secondary" onClick={() => navigate(`/${P}/${id}/edit`)}>
          Edit
        </Button>
        <Button data-testid={`${P}-delete`} variant="danger" onClick={() => setConfirming(true)}>
          Delete
        </Button>
      </Actions>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete ${data.reference}?`}
        description="Only a draft can be deleted."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={remove.isPending}
        onConfirm={() => remove.mutate()}
        confirmButtonProps={{ "data-testid": `${P}-confirm-delete` }}
      />
    </>
  );
}
