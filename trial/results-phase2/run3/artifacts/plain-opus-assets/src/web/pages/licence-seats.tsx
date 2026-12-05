import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, FilterBar, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { licenceSeatCreateSchema, type LicenceSeat } from "../../../src/shared/licence-seats.ts";
import { errorMessage, get } from "../api.ts";
import { Busy, byId, DataTable, DeleteControl, Detail, EmptyBox, ErrorAlert, NewButton, useLicences, usePeople } from "../components.tsx";
import { ResourceForm, useResourceForm } from "../form.tsx";
import { Link, navigate } from "../router.tsx";
import { createDraftStore, createFilterStore } from "../stores.ts";

const P = "licence-seats";
const KEYS = ["licenceId", "personId"] as const;
const useFilters = createFilterStore();
const useDraft = createDraftStore();

function listUrl(v: Record<string, string>) {
  const sp = new URLSearchParams();
  for (const k of KEYS) if (v[k]?.trim()) sp.set(k, v[k].trim());
  const s = sp.toString();
  return s ? `/licence-seats?${s}` : "/licence-seats";
}

export function SeatsList({ search }: { search: URLSearchParams }) {
  const applied: Record<string, string> = { licenceId: search.get("licenceId") ?? "", personId: search.get("personId") ?? "" };
  const filtering = Boolean(applied.licenceId || applied.personId);
  const filters = useFilters();
  useEffect(() => filters.reset({ ...applied }), [applied.licenceId, applied.personId]);
  const qs = listUrl(applied);
  const list = useQuery({ queryKey: [P, "list", qs], queryFn: () => get<LicenceSeat[]>(qs) });
  const people = usePeople();
  const licences = useLicences();
  const peopleMap = byId(people.data);
  const licenceMap = byId(licences.data);

  function apply(e: FormEvent) {
    e.preventDefault();
    navigate(listUrl(filters.values));
  }
  function clear() {
    filters.reset({});
    navigate("/licence-seats");
  }

  return (
    <div className="stack">
      <PageHeader eyebrow="Software" title="Licence seats" description="Each seat is a licence given to one person." actions={<NewButton path={P} />} />
      <FilterBar
        label="Filter seats"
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
        <TextField id={`${P}-filter-licenceId`} data-testid={`${P}-filter-licenceId`} label="Licence" placeholder="licence id" value={filters.values.licenceId ?? ""} onChange={(e) => filters.set("licenceId", e.target.value)} />
        <TextField id={`${P}-filter-personId`} data-testid={`${P}-filter-personId`} label="Person" placeholder="person id" value={filters.values.personId ?? ""} onChange={(e) => filters.set("personId", e.target.value)} />
      </FilterBar>
      {list.isPending || ((people.isPending || licences.isPending) && !list.isError) ? (
        <Busy />
      ) : list.isError ? (
        <ErrorAlert path={P} message={errorMessage(list.error)} />
      ) : list.data.length === 0 ? (
        filtering ? (
          <EmptyBox path={P} title="No seats match these filters" action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
        ) : (
          <EmptyBox path={P} title="No seats given out yet" action={<NewButton path={P} />} />
        )
      ) : (
        <DataTable<LicenceSeat>
          path={P}
          caption="Licence seats"
          rows={list.data}
          columns={[
            { key: "id", header: "Id", cell: (r) => <Link to={`/licence-seats/${r.id}`}>{r.id}</Link> },
            { key: "licenceId", header: "Licence", cell: (r) => <Link to={`/licences/${r.licenceId}`}>{licenceMap.get(r.licenceId)?.product ?? r.licenceId}</Link> },
            { key: "personId", header: "Person", cell: (r) => <Link to={`/people/${r.personId}`}>{peopleMap.get(r.personId)?.fullName ?? r.personId}</Link> },
          ]}
        />
      )}
    </div>
  );
}

export function SeatDetail({ id }: { id: string }) {
  const [alert, setAlert] = useState<string | null>(null);
  const seat = useQuery({ queryKey: [P, id], queryFn: () => get<LicenceSeat>(`/licence-seats/${id}`) });
  const people = usePeople();
  const licences = useLicences();
  if (seat.isPending) return <Busy />;
  if (seat.isError) return <ErrorAlert path={P} message={errorMessage(seat.error)} />;
  const s = seat.data;
  const licence = byId(licences.data).get(s.licenceId);
  const person = byId(people.data).get(s.personId);
  return (
    <div className="stack">
      <PageHeader
        eyebrow="Licence seat"
        title={`${licence?.product ?? "Licence"} → ${person?.fullName ?? "person"}`}
        actions={<DeleteControl path={P} url={`/licence-seats/${id}`} after="/licence-seats" what="this seat" onError={setAlert} />}
      />
      {alert ? <ErrorAlert path={P} message={alert} /> : null}
      <Detail
        path={P}
        items={[
          { label: "Id", value: s.id },
          { label: "Licence", value: <Link to={`/licences/${s.licenceId}`}>{licence?.product ?? s.licenceId}</Link> },
          { label: "Person", value: <Link to={`/people/${s.personId}`}>{person?.fullName ?? s.personId}</Link> },
        ]}
      />
    </div>
  );
}

export function SeatNew({ search }: { search: URLSearchParams }) {
  const draft = useDraft();
  const people = usePeople();
  const licences = useLicences();
  const preset = search.get("licenceId");
  useEffect(() => {
    if (preset) draft.set("licenceId", preset);
  }, [preset]);
  const form = useResourceForm({
    path: P,
    schema: licenceSeatCreateSchema,
    method: "POST",
    url: "/licence-seats",
    build: () => ({ licenceId: draft.values.licenceId ?? "", personId: draft.values.personId ?? "" }),
    onSaved: draft.clear,
  });
  return (
    <div className="stack">
      <PageHeader eyebrow="Licence seats" title="Give a seat" />
      <ResourceForm path={P} mode="new" {...form}>
        <SelectField
          id={`${P}-field-licenceId`}
          data-testid={`${P}-field-licenceId`}
          label="Licence"
          value={draft.values.licenceId ?? ""}
          onChange={(e) => draft.set("licenceId", e.target.value)}
          error={form.errors.licenceId}
        >
          <option value=""></option>
          {(licences.data ?? []).map((l) => (
            <option key={l.id} value={l.id}>
              {l.product}
            </option>
          ))}
        </SelectField>
        <SelectField
          id={`${P}-field-personId`}
          data-testid={`${P}-field-personId`}
          label="Person"
          value={draft.values.personId ?? ""}
          onChange={(e) => draft.set("personId", e.target.value)}
          error={form.errors.personId}
        >
          <option value=""></option>
          {(people.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.fullName}
            </option>
          ))}
        </SelectField>
      </ResourceForm>
    </div>
  );
}
