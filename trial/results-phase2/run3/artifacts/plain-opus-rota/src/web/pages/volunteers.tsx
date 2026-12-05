import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Card, Form, PageHeader } from "panel-frame-ui";
import { volunteerCreate, type Volunteer } from "../../shared/volunteers.ts";
import type { Signup } from "../../shared/signups.ts";
import { api, errorText, invalidateAll, keys, queryClient, useVolunteers } from "../api.ts";
import { Chips, DataTable, DeleteControl, Detail, Empty, Input, Loading, PageAlert, issuesToErrors, type FieldErrors } from "../kit.tsx";
import { Link, navigate } from "../router.tsx";
import { useVolunteerDraft, type VolunteerDraft } from "../stores.ts";
import { SignupsTable } from "./signups.tsx";

const P = "volunteers";

export function VolunteersList() {
  const q = useVolunteers();
  return (
    <>
      <PageHeader
        title="Volunteers"
        description="Everyone who sorts, distributes and drives."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate("/ui/volunteers/new")}>
            New
          </Button>
        }
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <PageAlert path={P} message={errorText(q.error)} />
      ) : q.data.length === 0 ? (
        <Empty path={P} title="No volunteers yet" description="Add the first volunteer to start the rota." />
      ) : (
        <DataTable
          path={P}
          caption="Volunteers"
          rows={q.data}
          columns={[
            { key: "fullName", cell: (v) => <Link to={`/ui/volunteers/${v.id}`}>{v.fullName}</Link> },
            { key: "phone" },
            { key: "email", cell: (v) => v.email ?? "" },
            { key: "userName" },
            { key: "shiftCount", align: "end" },
            { key: "shifts", cell: (v) => <Chips items={v.shifts.map((s) => s.title)} /> },
          ]}
        />
      )}
    </>
  );
}

function VolunteerFields({
  values,
  set,
  errors,
}: {
  values: VolunteerDraft;
  set: (p: Partial<VolunteerDraft>) => void;
  errors: FieldErrors;
}) {
  return (
    <>
      <Input path={P} field="fullName" value={values.fullName} onChange={(v) => set({ fullName: v })} error={errors.fullName} />
      <Input path={P} field="phone" value={values.phone} onChange={(v) => set({ phone: v })} error={errors.phone} />
      <Input path={P} field="email" type="email" value={values.email} onChange={(v) => set({ email: v })} error={errors.email} />
      <Input path={P} field="userName" value={values.userName} onChange={(v) => set({ userName: v })} error={errors.userName} />
    </>
  );
}

function useVolunteerSave(id?: string) {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (body: unknown) =>
      id ? api<Volunteer>("PATCH", `/volunteers/${id}`, body) : api<Volunteer>("POST", "/volunteers", body),
    onSuccess: (row) => {
      queryClient.setQueryData(keys.volunteer(row.id), row);
      void invalidateAll();
      if (!id) useVolunteerDraft.getState().reset();
      navigate(`/ui/volunteers/${row.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });
  function submit(e: FormEvent, values: VolunteerDraft) {
    e.preventDefault();
    setFormError(null);
    const parsed = volunteerCreate.safeParse(values);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error));
      return;
    }
    setErrors({});
    mutation.mutate({ ...parsed.data, email: parsed.data.email ?? null });
  }
  return { errors, formError, submit, busy: mutation.isPending };
}

export function VolunteerNew() {
  const { values, set } = useVolunteerDraft();
  const save = useVolunteerSave();
  return (
    <>
      <PageHeader title="New volunteer" />
      <Card>
        <Form
          noValidate
          busy={save.busy}
          error={save.formError ? <span data-testid={`${P}-form-error`}>{save.formError}</span> : undefined}
          onSubmit={(e) => save.submit(e, values)}
          actions={
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.busy}>
              Create
            </Button>
          }
        >
          <VolunteerFields values={values} set={set} errors={save.errors} />
        </Form>
      </Card>
    </>
  );
}

function useVolunteer(id: string) {
  return useQuery({ queryKey: keys.volunteer(id), queryFn: () => api<Volunteer>("GET", `/volunteers/${id}`) });
}

export function VolunteerEdit({ id }: { id: string }) {
  const q = useVolunteer(id);
  const [values, setValues] = useState<VolunteerDraft | null>(null);
  const save = useVolunteerSave(id);
  useEffect(() => {
    if (q.data && !values) {
      setValues({ fullName: q.data.fullName, phone: q.data.phone, email: q.data.email ?? "", userName: q.data.userName });
    }
  }, [q.data, values]);
  return (
    <>
      <PageHeader title="Edit volunteer" />
      {q.isError ? (
        <PageAlert path={P} message={errorText(q.error)} />
      ) : !values ? (
        <Loading />
      ) : (
        <Card>
          <Form
            noValidate
            busy={save.busy}
            error={save.formError ? <span data-testid={`${P}-form-error`}>{save.formError}</span> : undefined}
            onSubmit={(e) => save.submit(e, values)}
            actions={
              <Button type="submit" data-testid={`${P}-submit`} disabled={save.busy}>
                Save
              </Button>
            }
          >
            <VolunteerFields values={values} set={(p) => setValues({ ...values, ...p })} errors={save.errors} />
          </Form>
        </Card>
      )}
    </>
  );
}

export function VolunteerDetail({ id }: { id: string }) {
  const q = useVolunteer(id);
  const signups = useQuery({
    queryKey: keys.volunteerSignups(id),
    queryFn: () => api<Signup[]>("GET", `/volunteers/${id}/signups`),
    enabled: q.isSuccess,
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/volunteers/${id}`),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: keys.volunteer(id) });
      void invalidateAll();
      navigate("/ui/volunteers");
    },
    onError: (e) => setActionError(errorText(e)),
  });
  if (q.isPending) return <Loading />;
  if (q.isError) return <PageAlert path={P} message={errorText(q.error)} />;
  const v = q.data;
  return (
    <>
      <PageHeader
        eyebrow="Volunteer"
        title={v.fullName}
        actions={
          <>
            <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/ui/volunteers/${id}/edit`)}>
              Edit
            </Button>
            <DeleteControl path={P} what="this volunteer and their sign-ups" busy={del.isPending} onConfirm={() => del.mutate()} />
          </>
        }
      />
      <PageAlert path={P} message={actionError} />
      <Card>
        <Detail
          path={P}
          items={[
            ["Id", v.id],
            ["Full name", v.fullName],
            ["Phone", v.phone],
            ["Email", v.email ?? ""],
            ["User name", v.userName],
            ["Shift count", String(v.shiftCount)],
            ["Shifts", <Chips items={v.shifts.map((s) => s.title)} />],
          ]}
        />
      </Card>
      <h2 className="app-section-title">Sign-ups</h2>
      {signups.isPending ? (
        <Loading />
      ) : signups.isError ? (
        <PageAlert path="signups" message={errorText(signups.error)} />
      ) : signups.data.length === 0 ? (
        <Empty path="signups" title="No sign-ups yet" />
      ) : (
        <SignupsTable rows={signups.data} hide="volunteerId" />
      )}
    </>
  );
}
