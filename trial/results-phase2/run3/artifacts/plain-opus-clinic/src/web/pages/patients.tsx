import { patientCreateSchema, type Patient } from "../../shared/patients.ts";
import { api, errorMessage } from "../api.ts";
import { createDraftStore, DetailShell, optional, ResourceForm, SimpleList, useRow } from "../crud.tsx";
import { Busy, ErrorAlert, type FieldSpec } from "../ui.tsx";

const PATH = "patients";
const useDrafts = createDraftStore();

const fields: FieldSpec[] = [
  { name: "fullName", kind: "text" },
  { name: "phone", kind: "text" },
  { name: "email", kind: "email" },
  { name: "notes", kind: "textarea", helper: "Optional, up to 2000 characters" },
];

const payload = (mode: "create" | "edit") => (v: Record<string, string>) => ({
  fullName: v.fullName ?? "",
  phone: v.phone ?? "",
  email: optional(v.email, mode),
  notes: optional(v.notes, mode),
});

export function PatientList() {
  return (
    <SimpleList<Patient>
      path={PATH}
      title="Patients"
      emptyText="No patients yet."
      columns={[
        { label: "Full name", cell: (r) => r.fullName },
        { label: "Phone", cell: (r) => r.phone },
        { label: "Email", cell: (r) => r.email ?? "" },
      ]}
    />
  );
}

export function PatientNew() {
  return (
    <ResourceForm
      path={PATH}
      title="New patient"
      fields={fields}
      initial={{}}
      draftKey="new"
      store={useDrafts}
      schema={patientCreateSchema}
      toPayload={payload("create")}
      submitLabel="Create"
      send={(p) => api<Patient>("POST", `/${PATH}`, p)}
      cancelTo={`/${PATH}`}
    />
  );
}

export function PatientEdit({ id }: { id: string }) {
  const q = useRow<Patient>(PATH, id);
  if (q.isPending) return <Busy rows={5} />;
  if (q.isError) return <ErrorAlert testId={`${PATH}-alert`} message={errorMessage(q.error)} />;
  const row = q.data;
  return (
    <ResourceForm
      path={PATH}
      title={`Edit ${row.fullName}`}
      fields={fields}
      initial={{ fullName: row.fullName, phone: row.phone, email: row.email ?? "", notes: row.notes ?? "" }}
      draftKey={`edit-${id}`}
      store={useDrafts}
      schema={patientCreateSchema}
      toPayload={payload("edit")}
      submitLabel="Save"
      send={(p) => api<Patient>("PATCH", `/${PATH}/${id}`, p)}
      cancelTo={`/${PATH}/${id}`}
    />
  );
}

export function PatientDetail({ id }: { id: string }) {
  const q = useRow<Patient>(PATH, id);
  return (
    <DetailShell<Patient>
      path={PATH}
      query={q}
      title={(r) => r.fullName}
      canDelete
      deleteNoun="patient"
      items={(r) => [
        ["Full name", r.fullName],
        ["Phone", r.phone],
        ["Email", r.email ?? ""],
        ["Notes", r.notes ?? ""],
      ]}
    />
  );
}
