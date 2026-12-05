import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, DescriptionList, EmptyState, Form, PageHeader, TextField } from "panel-frame-ui";
import { supplierCreateSchema, supplierUpdateSchema, type Supplier } from "../shared/suppliers.ts";
import { ApiError, api, errorMessage } from "./api.ts";
import { DataTable, ErrorAlert, Loading, check, show, type Column } from "./common.tsx";
import { contractColumns } from "./contract-columns.tsx";
import { DeleteButton } from "./delete-button.tsx";
import { createDraftStore } from "./drafts.ts";
import { Link, navigate } from "./router.tsx";

const P = "suppliers";

const supplierColumns: Column<Supplier>[] = [
  { key: "name", header: "Name", cell: (s) => <Link to={`/suppliers/${s.id}`}>{s.name}</Link> },
  {
    key: "website",
    header: "Website",
    cell: (s) =>
      s.website ? (
        <a href={s.website} target="_blank" rel="noreferrer">
          {s.website}
        </a>
      ) : null,
  },
  { key: "phone", header: "Phone" },
  { key: "contractCount", header: "Contract count", align: "end" },
  { key: "activeValue", header: "Active value", align: "end" },
];

export function SuppliersList() {
  const query = useQuery({ queryKey: ["suppliers"], queryFn: api.suppliers });
  return (
    <div className="app-stack">
      <PageHeader
        title="Suppliers"
        description="Everyone we hold a contract with."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate("/suppliers/new")}>
            New
          </Button>
        }
      />
      {query.isPending ? (
        <Loading label="Loading suppliers" />
      ) : query.isError ? (
        <ErrorAlert testId={`${P}-alert`} message={errorMessage(query.error)} />
      ) : query.data.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          <EmptyState
            title="No suppliers yet"
            description="Add the first supplier to start entering contracts."
            action={<Button onClick={() => navigate("/suppliers/new")}>Add a supplier</Button>}
          />
        </div>
      ) : (
        <DataTable path={P} caption="Suppliers" columns={supplierColumns} rows={query.data} />
      )}
    </div>
  );
}

export function SupplierDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["suppliers", id], queryFn: () => api.supplier(id) });
  const contracts = useQuery({
    queryKey: ["suppliers", id, "contracts"],
    queryFn: () => api.supplierContracts(id),
    enabled: query.isSuccess,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteSupplier(id),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["suppliers", id] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      navigate("/suppliers");
    },
  });

  if (query.isPending) return <Loading label="Loading supplier" />;
  if (query.isError) return <ErrorAlert testId={`${P}-alert`} message={errorMessage(query.error)} />;
  const s = query.data;

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/suppliers">Suppliers</Link>}
        title={s.name}
        actions={
          <div className="app-actions">
            <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/suppliers/${id}/edit`)}>
              Edit
            </Button>
            <DeleteButton path={P} title={`Delete ${s.name}?`} busy={remove.isPending} onConfirm={() => remove.mutate()} />
          </div>
        }
      />
      {remove.isError ? <ErrorAlert testId={`${P}-alert`} message={errorMessage(remove.error)} /> : null}
      <DescriptionList
        data-testid={`${P}-detail`}
        items={[
          { label: "Id", value: s.id },
          { label: "Name", value: s.name },
          { label: "Website", value: s.website ? <a href={s.website}>{s.website}</a> : "" },
          { label: "Phone", value: show(s.phone) },
          { label: "Contract count", value: show(s.contractCount) },
          { label: "Active value", value: show(s.activeValue) },
        ]}
      />
      <h2 className="app-section-title">Contracts</h2>
      {contracts.isPending ? (
        <Loading label="Loading contracts" />
      ) : contracts.isError ? (
        <ErrorAlert testId="contracts-alert" message={errorMessage(contracts.error)} />
      ) : contracts.data.length === 0 ? (
        <div data-testid="contracts-empty">
          <EmptyState
            title="No contracts with this supplier"
            action={<Button onClick={() => navigate(`/contracts/new?supplierId=${id}`)}>Add a contract</Button>}
          />
        </div>
      ) : (
        <DataTable
          path="contracts"
          caption={`Contracts with ${s.name}`}
          columns={contractColumns.filter((c) => c.key !== "supplierId")}
          rows={contracts.data}
        />
      )}
    </div>
  );
}

type SupplierValues = { name: string; website: string; phone: string };
const useSupplierDrafts = createDraftStore<SupplierValues>();
const emptySupplier: SupplierValues = { name: "", website: "", phone: "" };

export function SupplierForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const key = id ?? "new";
  const existing = useQuery({ queryKey: ["suppliers", id], queryFn: () => api.supplier(id!), enabled: !!id });
  const draft = useSupplierDrafts((s) => s.drafts[key]);
  const setDraft = useSupplierDrafts((s) => s.setDraft);
  const clearDraft = useSupplierDrafts((s) => s.clearDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api.updateSupplier(id, body) : api.createSupplier(body)),
    onSuccess: (saved) => {
      clearDraft(key);
      qc.setQueryData(["suppliers", saved.id], saved);
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      navigate(`/suppliers/${saved.id}`);
    },
    onError: (error) => {
      setFormError(errorMessage(error));
      if (error instanceof ApiError) setErrors(error.fields);
    },
  });

  if (id && existing.isPending) return <Loading label="Loading supplier" />;
  if (id && existing.isError) return <ErrorAlert testId={`${P}-alert`} message={errorMessage(existing.error)} />;

  const s = existing.data;
  const values =
    draft ?? (id && s ? { name: s.name, website: s.website ?? "", phone: s.phone ?? "" } : emptySupplier);
  const change = (field: keyof SupplierValues) => (value: string) => setDraft(key, { ...values, [field]: value });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const body = { name: values.name, website: values.website || null, phone: values.phone || null };
    const result = check(id ? supplierUpdateSchema : supplierCreateSchema, body);
    if (!result.ok) {
      setErrors(result.fields);
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  const field = (name: keyof SupplierValues, required = false) => (
    <TextField
      id={`${P}-field-${name}`}
      data-testid={`${P}-field-${name}`}
      label={name === "name" ? "Name" : name === "website" ? "Website" : "Phone"}
      type="text"
      value={values[name]}
      required={required}
      error={errors[name]}
      onChange={(e) => change(name)(e.target.value)}
    />
  );

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/suppliers">Suppliers</Link>}
        title={id ? `Edit ${existing.data?.name ?? "supplier"}` : "New supplier"}
      />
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
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                clearDraft(key);
                navigate(id ? `/suppliers/${id}` : "/suppliers");
              }}
            >
              Cancel
            </Button>
          </>
        }
      >
        {field("name", true)}
        {field("website")}
        {field("phone")}
      </Form>
    </div>
  );
}
