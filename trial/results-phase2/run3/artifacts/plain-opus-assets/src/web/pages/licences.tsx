import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, PageHeader, TextField } from "panel-frame-ui";
import { licenceCreateSchema, type Licence } from "../../../src/shared/licences.ts";
import type { LicenceSeat } from "../../../src/shared/licence-seats.ts";
import { errorMessage, get } from "../api.ts";
import { Busy, byId, DataTable, DeleteControl, Detail, EmptyBox, ErrorAlert, NewButton, useLicences, usePeople } from "../components.tsx";
import { numberOrRaw, orNull, ResourceForm, useResourceForm } from "../form.tsx";
import { Link, navigate } from "../router.tsx";
import { createDraftStore } from "../stores.ts";

const P = "licences";
const useDraft = createDraftStore();

export function LicencesList() {
  const list = useLicences();
  return (
    <div className="stack">
      <PageHeader eyebrow="Software" title="Licences" description="Seats we pay for, and how many are in use." actions={<NewButton path={P} />} />
      {list.isPending ? (
        <Busy />
      ) : list.isError ? (
        <ErrorAlert path={P} message={errorMessage(list.error)} />
      ) : list.data.length === 0 ? (
        <EmptyBox path={P} title="No licences yet" action={<NewButton path={P} />} />
      ) : (
        <DataTable<Licence>
          path={P}
          caption="Licences"
          rows={list.data}
          columns={[
            { key: "product", header: "Product", cell: (r) => <Link to={`/licences/${r.id}`}>{r.product}</Link> },
            { key: "vendorUrl", header: "Vendor url" },
            { key: "seats", header: "Seats", align: "end" },
            { key: "expiresOn", header: "Expires on" },
            { key: "seatsUsed", header: "Seats used", align: "end" },
          ]}
        />
      )}
    </div>
  );
}

export function LicenceDetail({ id }: { id: string }) {
  const [alert, setAlert] = useState<string | null>(null);
  const licence = useQuery({ queryKey: [P, id], queryFn: () => get<Licence>(`/licences/${id}`) });
  const seats = useQuery({
    queryKey: [P, id, "licence-seats"],
    queryFn: () => get<LicenceSeat[]>(`/licences/${id}/licence-seats`),
    enabled: licence.isSuccess,
  });
  const people = usePeople();
  const peopleMap = byId(people.data);

  if (licence.isPending) return <Busy />;
  if (licence.isError) return <ErrorAlert path={P} message={errorMessage(licence.error)} />;
  const l = licence.data;
  return (
    <div className="stack">
      <PageHeader
        eyebrow="Licence"
        title={l.product}
        description={`${l.seatsUsed} of ${l.seats} seats in use`}
        actions={
          <div className="row-actions">
            <Button variant="secondary" onClick={() => navigate(`/licence-seats/new?licenceId=${encodeURIComponent(id)}`)}>
              Give a seat
            </Button>
            <Button data-testid={`${P}-edit`} variant="secondary" onClick={() => navigate(`/licences/${id}/edit`)}>
              Edit
            </Button>
            <DeleteControl path={P} url={`/licences/${id}`} after="/licences" what={l.product} onError={setAlert} />
          </div>
        }
      />
      {alert ? <ErrorAlert path={P} message={alert} /> : null}
      <Detail
        path={P}
        items={[
          { label: "Id", value: l.id },
          { label: "Product", value: l.product },
          { label: "Vendor url", value: l.vendorUrl ? <a href={l.vendorUrl} target="_blank" rel="noreferrer">{l.vendorUrl}</a> : "" },
          { label: "Seats", value: String(l.seats) },
          { label: "Expires on", value: l.expiresOn ?? "" },
          { label: "Seats used", value: String(l.seatsUsed) },
        ]}
      />
      <h2 className="section-title">Seats</h2>
      {seats.isPending || people.isPending ? (
        <Busy lines={2} />
      ) : seats.isError ? (
        <ErrorAlert path="licence-seats" message={errorMessage(seats.error)} />
      ) : (
        <DataTable<LicenceSeat>
          path="licence-seats"
          caption="Seats"
          rows={seats.data}
          empty="No seats in use"
          columns={[
            { key: "id", header: "Id", cell: (r) => <Link to={`/licence-seats/${r.id}`}>{r.id}</Link> },
            {
              key: "personId",
              header: "Person",
              cell: (r) => <Link to={`/people/${r.personId}`}>{peopleMap.get(r.personId)?.fullName ?? r.personId}</Link>,
            },
          ]}
        />
      )}
    </div>
  );
}

function LicenceFields({
  values,
  set,
  errors,
}: {
  values: Record<string, string>;
  set: (field: string, value: string) => void;
  errors: Record<string, string>;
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
      {text("product", "Product")}
      {text("vendorUrl", "Vendor url", "https://…")}
      {text("seats", "Seats", "1 to 10000")}
      {text("expiresOn", "Expires on", "YYYY-MM-DD")}
    </>
  );
}

const licenceBody = (v: Record<string, string>) => ({
  product: v.product ?? "",
  vendorUrl: orNull(v.vendorUrl ?? ""),
  seats: numberOrRaw(v.seats ?? ""),
  expiresOn: orNull(v.expiresOn ?? ""),
});

export function LicenceNew() {
  const draft = useDraft();
  const form = useResourceForm({
    path: P,
    schema: licenceCreateSchema,
    method: "POST",
    url: "/licences",
    build: () => licenceBody(draft.values),
    onSaved: draft.clear,
  });
  return (
    <div className="stack">
      <PageHeader eyebrow="Licences" title="New licence" />
      <ResourceForm path={P} mode="new" {...form}>
        <LicenceFields values={draft.values} set={draft.set} errors={form.errors} />
      </ResourceForm>
    </div>
  );
}

export function LicenceEdit({ id }: { id: string }) {
  const licence = useQuery({ queryKey: [P, id], queryFn: () => get<Licence>(`/licences/${id}`) });
  if (licence.isPending) return <Busy />;
  if (licence.isError) return <ErrorAlert path={P} message={errorMessage(licence.error)} />;
  return <LicenceEditForm licence={licence.data} />;
}

function LicenceEditForm({ licence }: { licence: Licence }) {
  const [values, setValues] = useState<Record<string, string>>({
    product: licence.product,
    vendorUrl: licence.vendorUrl ?? "",
    seats: String(licence.seats),
    expiresOn: licence.expiresOn ?? "",
  });
  const set = (f: string, v: string) => setValues((s) => ({ ...s, [f]: v }));
  const form = useResourceForm({
    path: P,
    // The form always sends every field, so the full schema checks it.
    schema: licenceCreateSchema,
    method: "PATCH",
    url: `/licences/${licence.id}`,
    build: () => licenceBody(values),
  });
  return (
    <div className="stack">
      <PageHeader eyebrow="Licences" title={`Edit ${licence.product}`} description={`${licence.seatsUsed} seats in use`} />
      <ResourceForm path={P} mode="edit" {...form}>
        <LicenceFields values={values} set={set} errors={form.errors} />
      </ResourceForm>
    </div>
  );
}
