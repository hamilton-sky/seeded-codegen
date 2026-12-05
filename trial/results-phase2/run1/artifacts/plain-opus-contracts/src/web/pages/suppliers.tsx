import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { Button, ConfirmDialog, DescriptionList, EmptyState, Form, PageHeader, TextField } from "panel-frame-ui";
import { supplierCreateSchema, supplierUpdateSchema, type Supplier } from "../../shared/suppliers.ts";
import type { Contract } from "../../shared/contracts.ts";
import { api, ApiError, errorMessage, type Page } from "../api.ts";
import { Busy, DataTable, ErrorAlert, ListPagination } from "../components.tsx";
import { check, labelOf, show } from "../format.ts";
import { Link, navigate, useLocation } from "../router.tsx";
import { contractColumns } from "./contracts.tsx";

const PAGE_SIZE = 10;

export const supplierColumns = [
  {
    key: "name",
    header: labelOf("name"),
    cell: (s: Supplier) => <Link to={`/suppliers/${s.id}`}>{s.name}</Link>,
  },
  { key: "website", header: labelOf("website"), cell: (s: Supplier) => show(s.website) },
  { key: "phone", header: labelOf("phone"), cell: (s: Supplier) => show(s.phone) },
  { key: "contractCount", header: labelOf("contractCount"), cell: (s: Supplier) => show(s.contractCount), align: "end" as const },
  { key: "activeValue", header: labelOf("activeValue"), cell: (s: Supplier) => show(s.activeValue), align: "end" as const },
];

export function SupplierList() {
  const { search } = useLocation();
  const page = Math.max(1, Number(search.get("page")) || 1);
  const query = useQuery({
    queryKey: ["suppliers", "list", page],
    queryFn: () => api<Page<Supplier>>("GET", `/suppliers?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`),
  });
  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Everyone we hold contracts with."
        actions={
          <Button data-testid="suppliers-new" onClick={() => navigate("/suppliers/new")}>
            New
          </Button>
        }
      />
      {query.isPending ? (
        <Busy />
      ) : query.isError ? (
        <ErrorAlert testId="suppliers-alert">{errorMessage(query.error)}</ErrorAlert>
      ) : query.data.items.length === 0 && page === 1 ? (
        <div data-testid="suppliers-empty">
          <EmptyState title="No suppliers yet" description="Add the first supplier to start recording contracts." />
        </div>
      ) : (
        <>
          <DataTable path="suppliers" caption="Suppliers" columns={supplierColumns} rows={query.data.items} />
          <ListPagination
            testId="suppliers-pagination"
            page={page}
            pageCount={Math.ceil(query.data.total / PAGE_SIZE)}
            onPageChange={(p) => navigate(`/suppliers?page=${p}`)}
          />
        </>
      )}
    </>
  );
}

type SupplierDraft = { name: string; website: string; phone: string };
const emptySupplier: SupplierDraft = { name: "", website: "", phone: "" };

type SupplierFormState = {
  key: string;
  values: SupplierDraft;
  errors: Record<string, string>;
  formError: string;
  start: (key: string, values: SupplierDraft) => void;
  set: (field: keyof SupplierDraft, value: string) => void;
  fail: (errors: Record<string, string>, formError: string) => void;
};

/** The supplier form's half-done values. */
const useSupplierForm = create<SupplierFormState>((set) => ({
  key: "",
  values: emptySupplier,
  errors: {},
  formError: "",
  start: (key, values) => set({ key, values, errors: {}, formError: "" }),
  set: (field, value) => set((s) => ({ values: { ...s.values, [field]: value } })),
  fail: (errors, formError) => set({ errors, formError }),
}));

export function SupplierForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const qc = useQueryClient();
  const existing = useQuery({
    queryKey: ["suppliers", id],
    queryFn: () => api<Supplier>("GET", `/suppliers/${id}`),
    enabled: editing,
  });
  const form = useSupplierForm();
  const formKey = editing ? `edit:${id}` : "new";
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!editing) {
      useSupplierForm.getState().start(formKey, emptySupplier);
      setReady(true);
    } else if (existing.data) {
      const s = existing.data;
      useSupplierForm.getState().start(formKey, { name: s.name, website: s.website ?? "", phone: s.phone ?? "" });
      setReady(true);
    }
  }, [editing, formKey, existing.data]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing ? api<Supplier>("PATCH", `/suppliers/${id}`, body) : api<Supplier>("POST", "/suppliers", body),
    onSuccess: (saved) => {
      qc.setQueryData(["suppliers", saved.id], saved);
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      void qc.invalidateQueries({ queryKey: ["contracts"] });
      navigate(`/suppliers/${saved.id}`);
    },
    onError: (error) => {
      const fields = error instanceof ApiError && error.fields ? error.fields : {};
      form.fail(fields, errorMessage(error));
    },
  });

  if (editing && existing.isError) return <ErrorAlert testId="suppliers-alert">{errorMessage(existing.error)}</ErrorAlert>;
  if (!ready || form.key !== formKey) return <Busy />;

  function submit(e: FormEvent) {
    e.preventDefault();
    const v = form.values;
    const body = {
      name: v.name,
      website: v.website.trim() === "" ? null : v.website.trim(),
      phone: v.phone.trim() === "" ? null : v.phone.trim(),
    };
    const result = check(editing ? supplierUpdateSchema : supplierCreateSchema, body);
    if (!result.ok) {
      form.fail(result.errors, "");
      return;
    }
    form.fail({}, "");
    save.mutate(result.data);
  }

  const field = (name: keyof SupplierDraft, extra: { type?: string; required?: boolean } = {}) => (
    <TextField
      id={`suppliers-field-${name}`}
      data-testid={`suppliers-field-${name}`}
      label={labelOf(name)}
      type={extra.type ?? "text"}
      value={form.values[name]}
      error={form.errors[name]}
      onChange={(e) => form.set(name, e.target.value)}
    />
  );

  return (
    <>
      <PageHeader title={editing ? `Edit ${existing.data?.name ?? "supplier"}` : "New supplier"} />
      <Form
        noValidate
        onSubmit={submit}
        busy={save.isPending}
        error={form.formError ? <span data-testid="suppliers-form-error">{form.formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid="suppliers-submit" disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
            <Button type="button" variant="quiet" onClick={() => navigate(editing ? `/suppliers/${id}` : "/suppliers")}>
              Cancel
            </Button>
          </>
        }
      >
        {field("name")}
        {field("website")}
        {field("phone")}
      </Form>
    </>
  );
}

export function SupplierDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState("");
  const supplier = useQuery({ queryKey: ["suppliers", id], queryFn: () => api<Supplier>("GET", `/suppliers/${id}`) });
  const contracts = useQuery({
    queryKey: ["suppliers", id, "contracts"],
    queryFn: () => api<Page<Contract>>("GET", `/suppliers/${id}/contracts`),
    enabled: supplier.isSuccess,
  });
  const remove = useMutation({
    mutationFn: () => api<null>("DELETE", `/suppliers/${id}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["suppliers", id] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      navigate("/suppliers");
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  if (supplier.isPending) return <Busy />;
  if (supplier.isError) return <ErrorAlert testId="suppliers-alert">{errorMessage(supplier.error)}</ErrorAlert>;
  const s = supplier.data;
  const childColumns = contractColumns.filter((c) => c.key !== "supplierId");

  return (
    <>
      <PageHeader
        eyebrow="Supplier"
        title={s.name}
        actions={
          <>
            <Button variant="secondary" data-testid="suppliers-edit" onClick={() => navigate(`/suppliers/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid="suppliers-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {actionError ? <ErrorAlert testId="suppliers-alert">{actionError}</ErrorAlert> : null}
      <DescriptionList
        data-testid="suppliers-detail"
        items={[
          { label: "Id", value: s.id },
          { label: labelOf("name"), value: s.name },
          { label: labelOf("website"), value: s.website ? <a href={s.website} target="_blank" rel="noreferrer">{s.website}</a> : "" },
          { label: labelOf("phone"), value: show(s.phone) },
          { label: labelOf("contractCount"), value: show(s.contractCount) },
          { label: labelOf("activeValue"), value: show(s.activeValue) },
        ]}
      />
      <section className="app-section">
        <h2>Contracts</h2>
        <div className="app-quick">
          <Button variant="secondary" onClick={() => navigate(`/contracts/new?supplierId=${id}`)}>
            New contract
          </Button>
        </div>
        {contracts.isPending ? (
          <Busy />
        ) : contracts.isError ? (
          <ErrorAlert testId="contracts-alert">{errorMessage(contracts.error)}</ErrorAlert>
        ) : (
          <DataTable
            path="contracts"
            caption={`Contracts with ${s.name}`}
            columns={childColumns}
            rows={contracts.data.items}
            empty="No contracts with this supplier yet."
          />
        )}
      </section>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete ${s.name}?`}
        description="A supplier with contracts cannot be removed."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmButtonProps={{ "data-testid": "suppliers-confirm-delete" }}
        onConfirm={() => {
          setConfirming(false);
          setActionError("");
          remove.mutate();
        }}
      />
    </>
  );
}
