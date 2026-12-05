import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, FilterBar, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { departments, personCreateSchema, type Person } from "../../../src/shared/people.ts";
import type { Laptop } from "../../../src/shared/laptops.ts";
import type { LicenceSeat } from "../../../src/shared/licence-seats.ts";
import { errorMessage, get } from "../api.ts";
import { Busy, byId, DataTable, DeleteControl, Detail, EmptyBox, ErrorAlert, NewButton, useLicences } from "../components.tsx";
import { ResourceForm, useResourceForm } from "../form.tsx";
import { Link, navigate } from "../router.tsx";
import { createDraftStore, createFilterStore } from "../stores.ts";
import { laptopColumns } from "./laptops.tsx";

const P = "people";
const useFilters = createFilterStore();
const useDraft = createDraftStore();

export function PeopleList({ search }: { search: URLSearchParams }) {
  const department = search.get("department") ?? "";
  const filters = useFilters();
  useEffect(() => filters.reset({ department }), [department]);
  const list = useQuery({
    queryKey: [P, "list", department],
    queryFn: () => get<Person[]>(department ? `/people?department=${encodeURIComponent(department)}` : "/people"),
  });

  function apply(e: FormEvent) {
    e.preventDefault();
    const d = (filters.values.department ?? "").trim();
    navigate(d ? `/people?department=${encodeURIComponent(d)}` : "/people");
  }
  function clear() {
    filters.reset({ department: "" });
    navigate("/people");
  }

  return (
    <div className="stack">
      <PageHeader eyebrow="Directory" title="People" description="Everyone, with how many laptops and seats they hold." actions={<NewButton path={P} />} />
      <FilterBar
        label="Filter people"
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
        <TextField
          id={`${P}-filter-department`}
          data-testid={`${P}-filter-department`}
          label="Department"
          placeholder={departments.join(" | ")}
          value={filters.values.department ?? ""}
          onChange={(e) => filters.set("department", e.target.value)}
        />
      </FilterBar>
      {list.isPending ? (
        <Busy />
      ) : list.isError ? (
        <ErrorAlert path={P} message={errorMessage(list.error)} />
      ) : list.data.length === 0 ? (
        department ? (
          <EmptyBox
            path={P}
            title="No people match these filters"
            description={`Nobody is in "${department}".`}
            action={<Button variant="secondary" onClick={clear}>Clear filters</Button>}
          />
        ) : (
          <EmptyBox path={P} title="No people yet" description="New joiners add themselves on their first day." action={<NewButton path={P} />} />
        )
      ) : (
        <DataTable<Person>
          path={P}
          caption="People"
          rows={list.data}
          columns={[
            { key: "fullName", header: "Full name", cell: (r) => <Link to={`/people/${r.id}`}>{r.fullName}</Link> },
            { key: "email", header: "Email" },
            { key: "department", header: "Department" },
            { key: "laptopCount", header: "Laptop count", align: "end" },
            { key: "seatCount", header: "Seat count", align: "end" },
          ]}
        />
      )}
    </div>
  );
}

export function PersonDetail({ id }: { id: string }) {
  const [alert, setAlert] = useState<string | null>(null);
  const person = useQuery({ queryKey: [P, id], queryFn: () => get<Person>(`/people/${id}`) });
  const laptops = useQuery({ queryKey: [P, id, "laptops"], queryFn: () => get<Laptop[]>(`/people/${id}/laptops`), enabled: person.isSuccess });
  const seats = useQuery({ queryKey: [P, id, "licence-seats"], queryFn: () => get<LicenceSeat[]>(`/people/${id}/licence-seats`), enabled: person.isSuccess });
  const licences = useLicences();
  const licenceMap = byId(licences.data);

  if (person.isPending) return <Busy />;
  if (person.isError) return <ErrorAlert path={P} message={errorMessage(person.error)} />;
  const p = person.data;
  return (
    <div className="stack">
      <PageHeader
        eyebrow="Person"
        title={p.fullName}
        actions={
          <div className="row-actions">
            <Button data-testid={`${P}-edit`} variant="secondary" onClick={() => navigate(`/people/${id}/edit`)}>
              Edit
            </Button>
            <DeleteControl path={P} url={`/people/${id}`} after="/people" what={p.fullName} onError={setAlert} />
          </div>
        }
      />
      {alert ? <ErrorAlert path={P} message={alert} /> : null}
      <Detail
        path={P}
        items={[
          { label: "Id", value: p.id },
          { label: "Full name", value: p.fullName },
          { label: "Email", value: p.email },
          { label: "Department", value: p.department },
          { label: "Laptop count", value: String(p.laptopCount) },
          { label: "Seat count", value: String(p.seatCount) },
        ]}
      />
      <h2 className="section-title">Laptops</h2>
      {laptops.isPending ? (
        <Busy lines={2} />
      ) : laptops.isError ? (
        <ErrorAlert path="laptops" message={errorMessage(laptops.error)} />
      ) : (
        <DataTable<Laptop> path="laptops" caption="Laptops" rows={laptops.data} columns={laptopColumns(null)} empty="No laptops" />
      )}
      <h2 className="section-title">Software seats</h2>
      {seats.isPending || licences.isPending ? (
        <Busy lines={2} />
      ) : seats.isError ? (
        <ErrorAlert path="licence-seats" message={errorMessage(seats.error)} />
      ) : (
        <DataTable<LicenceSeat>
          path="licence-seats"
          caption="Software seats"
          rows={seats.data}
          empty="No software seats"
          columns={[
            { key: "id", header: "Id", cell: (r) => <Link to={`/licence-seats/${r.id}`}>{r.id}</Link> },
            {
              key: "licenceId",
              header: "Licence",
              cell: (r) => <Link to={`/licences/${r.licenceId}`}>{licenceMap.get(r.licenceId)?.product ?? r.licenceId}</Link>,
            },
          ]}
        />
      )}
    </div>
  );
}

function PersonFields({
  values,
  set,
  errors,
}: {
  values: Record<string, string>;
  set: (field: string, value: string) => void;
  errors: Record<string, string>;
}) {
  return (
    <>
      <TextField
        id={`${P}-field-fullName`}
        data-testid={`${P}-field-fullName`}
        label="Full name"
        type="text"
        value={values.fullName ?? ""}
        onChange={(e) => set("fullName", e.target.value)}
        error={errors.fullName}
      />
      <TextField
        id={`${P}-field-email`}
        data-testid={`${P}-field-email`}
        label="Email"
        type="email"
        value={values.email ?? ""}
        onChange={(e) => set("email", e.target.value)}
        error={errors.email}
      />
      <SelectField
        id={`${P}-field-department`}
        data-testid={`${P}-field-department`}
        label="Department"
        value={values.department ?? ""}
        onChange={(e) => set("department", e.target.value)}
        error={errors.department}
      >
        <option value=""></option>
        {departments.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </SelectField>
    </>
  );
}

const personBody = (v: Record<string, string>) => ({
  fullName: v.fullName ?? "",
  email: (v.email ?? "").trim(),
  department: v.department ?? "",
});

export function PersonNew() {
  const draft = useDraft();
  const form = useResourceForm({
    path: P,
    schema: personCreateSchema,
    method: "POST",
    url: "/people",
    build: () => personBody(draft.values),
    onSaved: draft.clear,
  });
  return (
    <div className="stack">
      <PageHeader eyebrow="People" title="New person" description="Anyone may add themselves on their first day." />
      <ResourceForm path={P} mode="new" {...form}>
        <PersonFields values={draft.values} set={draft.set} errors={form.errors} />
      </ResourceForm>
    </div>
  );
}

export function PersonEdit({ id }: { id: string }) {
  const person = useQuery({ queryKey: [P, id], queryFn: () => get<Person>(`/people/${id}`) });
  if (person.isPending) return <Busy />;
  if (person.isError) return <ErrorAlert path={P} message={errorMessage(person.error)} />;
  return <PersonEditForm person={person.data} />;
}

function PersonEditForm({ person }: { person: Person }) {
  const [values, setValues] = useState<Record<string, string>>({
    fullName: person.fullName,
    email: person.email,
    department: person.department,
  });
  const set = (f: string, v: string) => setValues((s) => ({ ...s, [f]: v }));
  const form = useResourceForm({
    path: P,
    schema: personCreateSchema,
    method: "PATCH",
    url: `/people/${person.id}`,
    build: () => personBody(values),
  });
  return (
    <div className="stack">
      <PageHeader eyebrow="People" title={`Edit ${person.fullName}`} />
      <ResourceForm path={P} mode="edit" {...form}>
        <PersonFields values={values} set={set} errors={form.errors} />
      </ResourceForm>
    </div>
  );
}
