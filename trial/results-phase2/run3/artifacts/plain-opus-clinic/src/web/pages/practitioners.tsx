import {
  SPECIALTIES,
  practitionerCreateSchema,
  type Practitioner,
} from "../../shared/practitioners.ts";
import { api } from "../api.ts";
import { createDraftStore, DetailShell, ResourceForm, SimpleList, useRow } from "../crud.tsx";
import { Busy, ErrorAlert, type FieldSpec } from "../ui.tsx";
import { errorMessage } from "../api.ts";

const PATH = "practitioners";
const useDrafts = createDraftStore();

const fields: FieldSpec[] = [
  { name: "fullName", kind: "text" },
  { name: "specialty", kind: "select", options: SPECIALTIES.map((s) => ({ value: s, label: s })) },
  { name: "phone", kind: "text" },
];

const toPayload = (v: Record<string, string>) => ({
  fullName: v.fullName ?? "",
  specialty: v.specialty ?? "",
  phone: v.phone ?? "",
});

export function PractitionerList() {
  return (
    <SimpleList<Practitioner>
      path={PATH}
      title="Practitioners"
      emptyText="No practitioners yet."
      columns={[
        { label: "Full name", cell: (r) => r.fullName },
        { label: "Specialty", cell: (r) => r.specialty },
        { label: "Phone", cell: (r) => r.phone },
      ]}
    />
  );
}

export function PractitionerNew() {
  return (
    <ResourceForm
      path={PATH}
      title="New practitioner"
      fields={fields}
      initial={{}}
      draftKey="new"
      store={useDrafts}
      schema={practitionerCreateSchema}
      toPayload={toPayload}
      submitLabel="Create"
      send={(p) => api<Practitioner>("POST", `/${PATH}`, p)}
      cancelTo={`/${PATH}`}
    />
  );
}

export function PractitionerEdit({ id }: { id: string }) {
  const q = useRow<Practitioner>(PATH, id);
  if (q.isPending) return <Busy rows={4} />;
  if (q.isError) return <ErrorAlert testId={`${PATH}-alert`} message={errorMessage(q.error)} />;
  const row = q.data;
  return (
    <ResourceForm
      path={PATH}
      title={`Edit ${row.fullName}`}
      fields={fields}
      initial={{ fullName: row.fullName, specialty: row.specialty, phone: row.phone }}
      draftKey={`edit-${id}`}
      store={useDrafts}
      schema={practitionerCreateSchema}
      toPayload={toPayload}
      submitLabel="Save"
      send={(p) => api<Practitioner>("PATCH", `/${PATH}/${id}`, p)}
      cancelTo={`/${PATH}/${id}`}
    />
  );
}

export function PractitionerDetail({ id }: { id: string }) {
  const q = useRow<Practitioner>(PATH, id);
  return (
    <DetailShell<Practitioner>
      path={PATH}
      query={q}
      title={(r) => r.fullName}
      canDelete
      deleteNoun="practitioner"
      items={(r) => [
        ["Full name", r.fullName],
        ["Specialty", r.specialty],
        ["Phone", r.phone],
      ]}
    />
  );
}
