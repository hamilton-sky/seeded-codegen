import { useEffect, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Badge, Button, FilterBar, PageHeader, Pagination, SelectField, TextField, type TableColumn } from "panel-frame-ui";
import {
  laptopCreateSchema,
  type Laptop,
  type LaptopMove,
  type LaptopStatus,
  type Page,
} from "../../../src/shared/laptops.ts";
import type { Person } from "../../../src/shared/people.ts";
import { api, errorMessage, get, queryClient } from "../api.ts";
import { Busy, byId, DataTable, DeleteControl, Detail, EmptyBox, ErrorAlert, NewButton, usePeople } from "../components.tsx";
import { orNull, ResourceForm, useResourceForm } from "../form.tsx";
import { Link, navigate } from "../router.tsx";
import { createDraftStore, createFilterStore } from "../stores.ts";

const P = "laptops";
const PAGE_SIZE = 20;
const FILTER_KEYS = ["q", "status", "assignedToId", "warrantyEnds.gte", "warrantyEnds.lt"] as const;
const useFilters = createFilterStore();
const useDraft = createDraftStore();

const statusTone: Record<LaptopStatus, "success" | "accent" | "warning" | "neutral"> = {
  "in-stock": "success",
  assigned: "accent",
  repair: "warning",
  retired: "neutral",
};

export function StatusBadge({ status }: { status: LaptopStatus }) {
  return <Badge tone={statusTone[status]}>{status}</Badge>;
}

/** The laptop table's columns; without `people`, the Person column is left out (it's on a person's page). */
export function laptopColumns(people: Map<string, Person> | null): TableColumn<Laptop>[] {
  const cols: TableColumn<Laptop>[] = [
    { key: "serial", header: "Serial", cell: (r) => <Link to={`/laptops/${r.id}`}>{r.serial}</Link> },
    { key: "model", header: "Model" },
    { key: "purchasedOn", header: "Purchased on" },
    { key: "warrantyEnds", header: "Warranty ends" },
  ];
  if (people) {
    cols.push({
      key: "assignedToId",
      header: "Person",
      cell: (r) => (r.assignedToId ? <Link to={`/people/${r.assignedToId}`}>{people.get(r.assignedToId)?.fullName ?? r.assignedToId}</Link> : ""),
    });
  }
  cols.push({ key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> });
  return cols;
}

function listUrl(params: Record<string, string>, page: number): string {
  const sp = new URLSearchParams();
  for (const k of FILTER_KEYS) if (params[k]?.trim()) sp.set(k, params[k].trim());
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `/laptops?${s}` : "/laptops";
}

export function LaptopsList({ search }: { search: URLSearchParams }) {
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied: Record<string, string> = {};
  for (const k of FILTER_KEYS) applied[k] = search.get(k) ?? "";
  const appliedKey = FILTER_KEYS.map((k) => applied[k]).join("|");
  const filtering = FILTER_KEYS.some((k) => applied[k]);
  const filters = useFilters();
  useEffect(() => filters.reset({ ...applied }), [appliedKey]);

  const api_ = new URLSearchParams();
  for (const k of FILTER_KEYS) if (applied[k]) api_.set(k, applied[k]);
  api_.set("limit", String(PAGE_SIZE));
  api_.set("offset", String((page - 1) * PAGE_SIZE));
  const qs = api_.toString();
  const list = useQuery({
    queryKey: [P, "list", qs],
    queryFn: () => get<Page<Laptop>>(`/laptops?${qs}`),
    placeholderData: keepPreviousData,
  });
  const people = usePeople();
  const peopleMap = byId(people.data);

  function apply(e: FormEvent) {
    e.preventDefault();
    navigate(listUrl(filters.values, 1));
  }
  function clear() {
    filters.reset({});
    navigate("/laptops");
  }
  const pageCount = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;
  const v = filters.values;

  return (
    <div className="stack">
      <PageHeader eyebrow="Hardware" title="Laptops" description="Who has which laptop, and when its warranty runs out." actions={<NewButton path={P} />} />
      <FilterBar
        label="Search laptops"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="secondary" data-testid={`${P}-clear-filters`} onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        <TextField id={`${P}-search`} data-testid={`${P}-search`} type="search" label="Search" placeholder="serial or model" value={v.q ?? ""} onChange={(e) => filters.set("q", e.target.value)} />
        <TextField id={`${P}-filter-status`} data-testid={`${P}-filter-status`} label="Status" placeholder="in-stock | assigned | repair | retired" value={v.status ?? ""} onChange={(e) => filters.set("status", e.target.value)} />
        <TextField id={`${P}-filter-assignedToId`} data-testid={`${P}-filter-assignedToId`} label="Person" placeholder="person id" value={v.assignedToId ?? ""} onChange={(e) => filters.set("assignedToId", e.target.value)} />
        <TextField id={`${P}-filter-warrantyEnds-min`} data-testid={`${P}-filter-warrantyEnds-min`} label="Warranty ends from" placeholder="YYYY-MM-DD" value={v["warrantyEnds.gte"] ?? ""} onChange={(e) => filters.set("warrantyEnds.gte", e.target.value)} />
        <TextField id={`${P}-filter-warrantyEnds-max`} data-testid={`${P}-filter-warrantyEnds-max`} label="Warranty ends to" placeholder="YYYY-MM-DD" value={v["warrantyEnds.lt"] ?? ""} onChange={(e) => filters.set("warrantyEnds.lt", e.target.value)} />
      </FilterBar>
      {list.isPending || (people.isPending && !list.isError) ? (
        <Busy />
      ) : list.isError ? (
        <ErrorAlert path={P} message={errorMessage(list.error)} />
      ) : list.data.items.length === 0 ? (
        filtering ? (
          <EmptyBox path={P} title="No laptops match these filters" description="Try other filters, or clear them." action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
        ) : page > 1 ? (
          <EmptyBox path={P} title="Nothing on this page" action={<Button variant="secondary" onClick={() => navigate("/laptops")}>First page</Button>} />
        ) : (
          <EmptyBox path={P} title="No laptops yet" description="Add the first one." action={<NewButton path={P} />} />
        )
      ) : (
        <>
          <DataTable<Laptop> path={P} caption="Laptops" rows={list.data.items} columns={laptopColumns(peopleMap)} />
          <div data-testid={`${P}-pagination`}>
            <Pagination page={page} pageCount={pageCount} onPageChange={(n) => navigate(listUrl(applied, n))} />
          </div>
        </>
      )}
    </div>
  );
}

const moves: { move: LaptopMove; label: string }[] = [
  { move: "repair", label: "Repair" },
  { move: "repaired", label: "Repaired" },
  { move: "retire", label: "Retire" },
];

export function LaptopDetail({ id }: { id: string }) {
  const [alert, setAlert] = useState<string | null>(null);
  const laptop = useQuery({ queryKey: [P, id], queryFn: () => get<Laptop>(`/laptops/${id}`) });
  const people = usePeople();
  const move = useMutation({
    mutationFn: (m: LaptopMove) => api<Laptop>("POST", `/laptops/${id}/${m}`),
    onMutate: () => setAlert(null),
    onSuccess: async (row) => {
      queryClient.setQueryData([P, id], row);
      await queryClient.invalidateQueries({ predicate: (q) => !(q.queryKey[0] === P && q.queryKey[1] === id) });
    },
    onError: (e) => setAlert(errorMessage(e)),
  });

  if (laptop.isPending) return <Busy />;
  if (laptop.isError) return <ErrorAlert path={P} message={errorMessage(laptop.error)} />;
  const l = laptop.data;
  const owner = l.assignedToId ? byId(people.data).get(l.assignedToId) : undefined;
  return (
    <div className="stack">
      <PageHeader
        eyebrow="Laptop"
        title={l.serial}
        description={l.model}
        actions={
          <div className="row-actions">
            {moves.map(({ move: m, label }) => (
              <Button key={m} variant="secondary" data-testid={`${P}-action-${m}`} disabled={move.isPending} onClick={() => move.mutate(m)}>
                {label}
              </Button>
            ))}
            <Button data-testid={`${P}-edit`} variant="secondary" onClick={() => navigate(`/laptops/${id}/edit`)}>
              Edit
            </Button>
            <DeleteControl path={P} url={`/laptops/${id}`} after="/laptops" what={l.serial} onError={setAlert} />
          </div>
        }
      />
      {alert ? <ErrorAlert path={P} message={alert} /> : null}
      <Detail
        path={P}
        items={[
          { label: "Id", value: l.id },
          { label: "Serial", value: l.serial },
          { label: "Model", value: l.model },
          { label: "Purchased on", value: l.purchasedOn },
          { label: "Warranty ends", value: l.warrantyEnds },
          {
            label: "Person",
            value: l.assignedToId ? <Link to={`/people/${l.assignedToId}`}>{owner?.fullName ?? l.assignedToId}</Link> : "",
          },
          { label: "Status", value: l.status },
        ]}
      />
    </div>
  );
}

function LaptopFields({
  values,
  set,
  errors,
  people,
}: {
  values: Record<string, string>;
  set: (field: string, value: string) => void;
  errors: Record<string, string>;
  people: Person[];
}) {
  const text = (field: string, label: string, placeholder?: string) => (
    <TextField
      id={`${P}-field-${field}`}
      data-testid={`${P}-field-${field}`}
      label={label}
      type="text"
      placeholder={placeholder}
      value={values[field] ?? ""}
      onChange={(e) => set(field, e.target.value)}
      error={errors[field]}
    />
  );
  return (
    <>
      {text("serial", "Serial", "4 to 30 letters and digits")}
      {text("model", "Model")}
      {text("purchasedOn", "Purchased on", "YYYY-MM-DD")}
      {text("warrantyEnds", "Warranty ends", "YYYY-MM-DD")}
      <SelectField
        id={`${P}-field-assignedToId`}
        data-testid={`${P}-field-assignedToId`}
        label="Person"
        value={values.assignedToId ?? ""}
        onChange={(e) => set("assignedToId", e.target.value)}
        error={errors.assignedToId}
      >
        <option value=""></option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.fullName}
          </option>
        ))}
      </SelectField>
    </>
  );
}

const laptopBody = (v: Record<string, string>) => ({
  serial: (v.serial ?? "").trim(),
  model: v.model ?? "",
  purchasedOn: (v.purchasedOn ?? "").trim(),
  warrantyEnds: (v.warrantyEnds ?? "").trim(),
  assignedToId: orNull(v.assignedToId ?? ""),
});

export function LaptopNew() {
  const draft = useDraft();
  const people = usePeople();
  const form = useResourceForm({
    path: P,
    schema: laptopCreateSchema,
    method: "POST",
    url: "/laptops",
    build: () => laptopBody(draft.values),
    onSaved: draft.clear,
  });
  return (
    <div className="stack">
      <PageHeader eyebrow="Laptops" title="New laptop" />
      <ResourceForm path={P} mode="new" {...form}>
        <LaptopFields values={draft.values} set={draft.set} errors={form.errors} people={people.data ?? []} />
      </ResourceForm>
    </div>
  );
}

export function LaptopEdit({ id }: { id: string }) {
  const laptop = useQuery({ queryKey: [P, id], queryFn: () => get<Laptop>(`/laptops/${id}`) });
  const people = usePeople();
  if (laptop.isPending || people.isPending) return <Busy />;
  if (laptop.isError) return <ErrorAlert path={P} message={errorMessage(laptop.error)} />;
  return <LaptopEditForm laptop={laptop.data} people={people.data ?? []} />;
}

function LaptopEditForm({ laptop, people }: { laptop: Laptop; people: Person[] }) {
  const [values, setValues] = useState<Record<string, string>>({
    serial: laptop.serial,
    model: laptop.model,
    purchasedOn: laptop.purchasedOn,
    warrantyEnds: laptop.warrantyEnds,
    assignedToId: laptop.assignedToId ?? "",
  });
  const set = (f: string, v: string) => setValues((s) => ({ ...s, [f]: v }));
  const form = useResourceForm({
    path: P,
    // The form always sends every field, so the full schema (with its date check) applies.
    schema: laptopCreateSchema,
    method: "PATCH",
    url: `/laptops/${laptop.id}`,
    build: () => laptopBody(values),
  });
  return (
    <div className="stack">
      <PageHeader eyebrow="Laptops" title={`Edit ${laptop.serial}`} description={`Status: ${laptop.status}`} />
      <ResourceForm path={P} mode="edit" {...form}>
        <LaptopFields values={values} set={set} errors={form.errors} people={people} />
      </ResourceForm>
    </div>
  );
}
