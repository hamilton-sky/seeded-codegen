import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { Button, ConfirmDialog, DescriptionList, EmptyState, Form, PageHeader, TextField } from "panel-frame-ui";
import type { Contract } from "../../shared/contracts.ts";
import { fieldErrors } from "../../shared/contracts.ts";
import { supplierCreateSchema, type Supplier } from "../../shared/suppliers.ts";
import { api, ApiError, labelOf, messageOf, queryClient } from "../api.ts";
import { Actions, DataTable, ErrorAlert, Loading } from "../components.tsx";
import { Link, navigate } from "../router.tsx";
import { contractColumns } from "./contractColumns.tsx";

const P = "suppliers";

export function useSuppliers() {
  return useQuery({ queryKey: ["suppliers"], queryFn: () => api<Supplier[]>("GET", "/suppliers") });
}

export function SupplierList() {
  const { data, isPending, error } = useSuppliers();
  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Everyone we hold a contract with, and what their active contracts are worth a year."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate(`/${P}/new`)}>
            New
          </Button>
        }
      />
      {isPending ? (
        <Loading />
      ) : error ? (
        <ErrorAlert testId={`${P}-alert`} error={error} />
      ) : data.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          <EmptyState title="No suppliers yet" description="Add the first supplier to start recording contracts." />
        </div>
      ) : (
        <DataTable
          path={P}
          caption="Suppliers"
          rows={data}
          columns={[
            { key: "name", header: "Name", cell: (s) => <Link to={`/${P}/${s.id}`}>{s.name}</Link> },
            { key: "website", header: "Website", cell: (s) => (s.website ? <a href={s.website} target="_blank" rel="noreferrer">{s.website}</a> : null) },
            { key: "phone", header: "Phone" },
            { key: "contractCount", header: labelOf("contractCount"), align: "end" },
            { key: "activeValue", header: labelOf("activeValue"), align: "end" },
          ]}
        />
      )}
    </>
  );
}

type SupplierDraft = { name: string; website: string; phone: string };
const emptyDraft: SupplierDraft = { name: "", website: "", phone: "" };

/** A new supplier form left half done survives moving to another page and back. */
const useNewSupplierDraft = create<{ draft: SupplierDraft; set: (d: SupplierDraft) => void; clear: () => void }>((set) => ({
  draft: emptyDraft,
  set: (draft) => set({ draft }),
  clear: () => set({ draft: emptyDraft }),
}));

export function SupplierForm({ id }: { id?: string }) {
  const existing = useQuery({
    queryKey: ["supplier", id],
    queryFn: () => api<Supplier>("GET", `/suppliers/${id}`),
    enabled: Boolean(id),
  });
  if (id && existing.isPending) return <Loading />;
  if (id && existing.error) return <ErrorAlert testId={`${P}-alert`} error={existing.error} />;
  const row = existing.data;
  return (
    <SupplierFormBody
      id={id}
      initial={row ? { name: row.name, website: row.website ?? "", phone: row.phone ?? "" } : undefined}
    />
  );
}

function SupplierFormBody({ id, initial }: { id?: string; initial?: SupplierDraft }) {
  const stored = useNewSupplierDraft();
  const [local, setLocal] = useState<SupplierDraft>(initial ?? emptyDraft);
  const values = id ? local : stored.draft;
  const setValues = (v: SupplierDraft) => (id ? setLocal(v) : stored.set(v));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();

  const save = useMutation({
    mutationFn: (body: unknown) =>
      id ? api<Supplier>("PATCH", `/${P}/${id}`, body) : api<Supplier>("POST", `/${P}`, body),
    onSuccess: (saved) => {
      queryClient.setQueryData(["supplier", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      if (!id) stored.clear();
      navigate(`/${P}/${saved.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 400 && Object.keys(err.fields).some((k) => k in emptyDraft)) {
        setErrors(err.fields);
      }
      setFormError(messageOf(err));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const body = { name: values.name, website: values.website || null, phone: values.phone || null };
    const result = supplierCreateSchema.safeParse(body);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  const field = (name: keyof SupplierDraft, hint?: string) => (
    <TextField
      id={`${P}-field-${name}`}
      data-testid={`${P}-field-${name}`}
      label={labelOf(name)}
      hint={hint}
      type="text"
      value={values[name]}
      error={errors[name]}
      onChange={(e) => setValues({ ...values, [name]: e.target.value })}
    />
  );

  return (
    <>
      <PageHeader title={id ? "Edit supplier" : "New supplier"} />
      <Form
        noValidate
        onSubmit={submit}
        busy={save.isPending}
        error={formError ? <span data-testid={`${P}-form-error`}>{formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <Button type="button" variant="quiet" onClick={() => navigate(id ? `/${P}/${id}` : `/${P}`)}>
              Cancel
            </Button>
          </>
        }
      >
        {field("name")}
        {field("website", "Starts with http:// or https://")}
        {field("phone")}
      </Form>
    </>
  );
}

export function SupplierDetail({ id }: { id: string }) {
  const { data, isPending, error } = useQuery({
    queryKey: ["supplier", id],
    queryFn: () => api<Supplier>("GET", `/${P}/${id}`),
  });
  const contracts = useQuery({
    queryKey: ["supplier-contracts", id],
    queryFn: () => api<Contract[]>("GET", `/${P}/${id}/contracts`),
    enabled: Boolean(data),
  });
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${id}`),
    onSuccess: () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: ["supplier", id] });
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      navigate(`/${P}`);
    },
    onError: () => setConfirming(false),
  });

  if (isPending) return <Loading />;
  if (error) return <ErrorAlert testId={`${P}-alert`} error={error} />;

  return (
    <>
      <PageHeader eyebrow="Supplier" title={data.name} />
      <ErrorAlert testId={`${P}-alert`} error={remove.error} />
      <DescriptionList
        data-testid={`${P}-detail`}
        items={[
          { label: "Id", value: data.id },
          { label: "Name", value: data.name },
          { label: "Website", value: data.website ? <a href={data.website} target="_blank" rel="noreferrer">{data.website}</a> : "" },
          { label: "Phone", value: data.phone ?? "" },
          { label: labelOf("contractCount"), value: String(data.contractCount) },
          { label: labelOf("activeValue"), value: String(data.activeValue) },
        ]}
      />
      <Actions>
        <Button data-testid={`${P}-edit`} variant="secondary" onClick={() => navigate(`/${P}/${id}/edit`)}>
          Edit
        </Button>
        <Button data-testid={`${P}-delete`} variant="danger" onClick={() => setConfirming(true)}>
          Delete
        </Button>
        <Button variant="quiet" onClick={() => navigate(`/contracts/new?supplierId=${encodeURIComponent(id)}`)}>
          New contract with this supplier
        </Button>
      </Actions>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete ${data.name}?`}
        description="A supplier with contracts cannot be removed."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={remove.isPending}
        onConfirm={() => remove.mutate()}
        confirmButtonProps={{ "data-testid": `${P}-confirm-delete` }}
      />
      <section className="app-section">
        <h2>Contracts</h2>
        {contracts.isPending ? (
          <Loading />
        ) : contracts.error ? (
          <ErrorAlert testId="contracts-alert" error={contracts.error} />
        ) : contracts.data.length === 0 ? (
          <p className="app-muted">No contracts with this supplier yet.</p>
        ) : (
          <DataTable path="contracts" caption={`Contracts with ${data.name}`} rows={contracts.data} columns={contractColumns(undefined, false)} />
        )}
      </section>
    </>
  );
}
