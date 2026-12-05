import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Form, PageHeader, TextField } from "panel-frame-ui";
import { volunteerCreateSchema, volunteerUpdateSchema, type Volunteer } from "../../shared/volunteers.ts";
import { zodFieldErrors } from "../../shared/errors.ts";
import { api, ApiError, errorMessage, invalidateAll, queryClient } from "../lib/api.ts";
import { useChildSignups, useShifts, useVolunteer, useVolunteers } from "../lib/queries.ts";
import { Link, navigate } from "../lib/router.tsx";
import { useSession } from "../lib/session.ts";
import { Chips, DataTable, DeleteControl, Detail, Empty, Loading, PageAlert, RowLink, label, show, type Column } from "../components.tsx";
import { SignupChildTable } from "./signups.tsx";

const P = "volunteers";

function useShiftTitles() {
  const shifts = useShifts();
  const titles = new Map((shifts.data ?? []).map((s) => [s.id, s.title]));
  return { titles, pending: shifts.isPending };
}

export function VolunteersList() {
  const list = useVolunteers();
  const { titles, pending } = useShiftTitles();
  const columns: Column<Volunteer>[] = [
    { key: "fullName", header: label("fullName"), cell: (v) => <RowLink href={`/ui/${P}/${v.id}`}>{v.fullName}</RowLink> },
    { key: "phone", header: label("phone"), cell: (v) => v.phone },
    { key: "email", header: label("email"), cell: (v) => show(v.email) },
    { key: "userName", header: label("userName"), cell: (v) => v.userName },
    { key: "shiftCount", header: label("shiftCount"), cell: (v) => show(v.shiftCount) },
    { key: "shifts", header: "Shifts", cell: (v) => <Chips items={v.shiftIds.map((id) => titles.get(id) ?? id)} /> },
  ];
  return (
    <>
      <PageHeader
        title="Volunteers"
        description="Everyone who can pick up shifts."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate(`/ui/${P}/new`)}>
            New
          </Button>
        }
      />
      {list.isPending || pending ? (
        <Loading />
      ) : list.isError ? (
        <PageAlert testId={`${P}-alert`} message={errorMessage(list.error)} />
      ) : list.data.length === 0 ? (
        <Empty testId={`${P}-empty`} title="No volunteers yet" description="Add the first volunteer to start the rota." />
      ) : (
        <DataTable path={P} caption="Volunteers" columns={columns} rows={list.data} />
      )}
    </>
  );
}

type Values = { fullName: string; phone: string; email: string; userName: string };
const FIELDS: { key: keyof Values; type: string; autoComplete: string }[] = [
  { key: "fullName", type: "text", autoComplete: "name" },
  { key: "phone", type: "text", autoComplete: "tel" },
  { key: "email", type: "email", autoComplete: "email" },
  { key: "userName", type: "text", autoComplete: "username" },
];

function VolunteerFormBody({ initial, existing }: { initial: Values; existing?: Volunteer }) {
  const [values, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: unknown) =>
      existing ? api<Volunteer>("PATCH", `/${P}/${existing.id}`, body) : api<Volunteer>("POST", `/${P}`, body),
    onSuccess: async (row) => {
      queryClient.setQueryData(["volunteers", "one", row.id], row);
      await invalidateAll();
      navigate(`/ui/${P}/${row.id}`);
    },
    onError: (e) => {
      setFormError(errorMessage(e));
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setAuthError(e.message);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setAuthError(null);
    const body = { ...values, email: values.email.trim() === "" ? null : values.email };
    const parsed = (existing ? volunteerUpdateSchema : volunteerCreateSchema).safeParse(body);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(body);
  };

  return (
    <>
      <PageAlert testId={`${P}-alert`} message={authError} />
      <Form
        onSubmit={submit}
        noValidate
        busy={save.isPending}
        error={formError ? <span data-testid={`${P}-form-error`}>{formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending}>
              {existing ? "Save" : "Create"}
            </Button>
            <Link className="pf-button pf-button-quiet" href={existing ? `/ui/${P}/${existing.id}` : `/ui/${P}`}>
              Back
            </Link>
          </>
        }
      >
        {FIELDS.map((f) => (
          <TextField
            key={f.key}
            id={`${P}-field-${f.key}`}
            data-testid={`${P}-field-${f.key}`}
            label={label(f.key)}
            type={f.type}
            autoComplete={f.autoComplete}
            hint={f.key === "email" ? "Optional" : undefined}
            value={values[f.key]}
            error={errors[f.key]}
            onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
          />
        ))}
      </Form>
    </>
  );
}

export function VolunteerNew() {
  const { userId, role } = useSession();
  return (
    <>
      <PageHeader title="New volunteer" description="Coordinators add anyone; everyone else adds themselves." />
      <VolunteerFormBody initial={{ fullName: "", phone: "", email: "", userName: role === "coordinator" ? "" : (userId ?? "") }} />
    </>
  );
}

export function VolunteerEdit({ id }: { id: string }) {
  const one = useVolunteer(id);
  return (
    <>
      <PageHeader title="Edit volunteer" />
      {one.isPending ? (
        <Loading />
      ) : one.isError ? (
        <PageAlert testId={`${P}-alert`} message={errorMessage(one.error)} />
      ) : (
        <VolunteerFormBody
          key={one.data.id}
          existing={one.data}
          initial={{ fullName: one.data.fullName, phone: one.data.phone, email: one.data.email ?? "", userName: one.data.userName }}
        />
      )}
    </>
  );
}

export function VolunteerDetail({ id }: { id: string }) {
  const one = useVolunteer(id);
  const { titles, pending } = useShiftTitles();
  const [alert, setAlert] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${id}`),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ["volunteers", "one", id] });
      await invalidateAll();
      navigate(`/ui/${P}`);
    },
    onError: (e) => setAlert(errorMessage(e)),
  });
  const children = useChildSignups("volunteers", id, one.isSuccess);

  if (one.isPending || pending) return <Loading />;
  if (one.isError) return <PageAlert testId={`${P}-alert`} message={errorMessage(one.error)} />;
  const v = one.data;
  return (
    <>
      <PageHeader
        eyebrow="Volunteer"
        title={v.fullName}
        actions={
          <>
            <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/ui/${P}/${v.id}/edit`)}>
              Edit
            </Button>
            <DeleteControl path={P} what="volunteer and their sign-ups" busy={remove.isPending} onConfirm={() => remove.mutateAsync().catch(() => undefined)} />
          </>
        }
      />
      <PageAlert testId={`${P}-alert`} message={alert} />
      <Detail
        testId={`${P}-detail`}
        items={[
          { label: "Id", value: v.id },
          { label: label("fullName"), value: v.fullName },
          { label: label("phone"), value: v.phone },
          { label: label("email"), value: show(v.email) },
          { label: label("userName"), value: v.userName },
          { label: label("shiftCount"), value: show(v.shiftCount) },
          { label: "Shifts", value: <Chips items={v.shiftIds.map((sid) => titles.get(sid) ?? sid)} /> },
        ]}
      />
      <h2 className="app-section-title">Sign-ups</h2>
      <SignupChildTable query={children} hide="volunteerId" />
    </>
  );
}
