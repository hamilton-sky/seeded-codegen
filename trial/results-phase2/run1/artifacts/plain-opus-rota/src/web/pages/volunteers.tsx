import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Card, EmptyState, Form, PageHeader, TextField, type TableColumn } from "panel-frame-ui";
import { fieldErrors } from "../../shared/errors.ts";
import { volunteerCreate, volunteerUpdate } from "../../shared/volunteers.ts";
import { api, dropFromLists, invalidateAll, keys, queryClient, type Signup, type Volunteer } from "../api.ts";
import { Chips, DeleteButton, Detail, ErrorAlert, Loading, NewButton, RowTable } from "../common.tsx";
import { navigate } from "../router.tsx";
import { volunteerDrafts } from "../stores.ts";
import { ChildSignups, useShifts, useVolunteers } from "./signupsTable.tsx";

const P = "volunteers";
const FIELDS = ["fullName", "phone", "email", "userName"] as const;
const LABELS: Record<(typeof FIELDS)[number], string> = {
  fullName: "Full name",
  phone: "Phone",
  email: "Email",
  userName: "User name",
};

function useShiftTitles() {
  const shifts = useShifts();
  const map = new Map((shifts.data ?? []).map((s) => [s.id, s.title]));
  return (ids: string[]) => ids.map((id) => map.get(id) ?? id);
}

export function VolunteerList() {
  const list = useVolunteers();
  const titles = useShiftTitles();
  const columns: TableColumn<Volunteer>[] = [
    { key: "fullName", header: "Full name" },
    { key: "phone", header: "Phone" },
    { key: "email", header: "Email" },
    { key: "userName", header: "User name" },
    { key: "shiftCount", header: "Shift count", align: "end" },
    { key: "shiftIds", header: "Shifts", cell: (r) => <Chips items={titles(r.shiftIds)} /> },
  ];
  return (
    <>
      <PageHeader title="Volunteers" description="Everyone who helps out, and how many shifts they are on." actions={<NewButton path={P} />} />
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorAlert testid={`${P}-alert`} error={list.error} />
      ) : list.data.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          <EmptyState title="No volunteers yet" description="Add the first volunteer to start the rota." action={<NewButton path={P} />} />
        </div>
      ) : (
        <Card>
          <RowTable path={P} caption="Volunteers" columns={columns} rows={list.data} />
        </Card>
      )}
    </>
  );
}

export function VolunteerDetail({ id }: { id: string }) {
  const row = useQuery({ queryKey: [...keys.volunteers, id], queryFn: () => api<Volunteer>("GET", `/volunteers/${id}`) });
  const signups = useQuery({
    queryKey: [...keys.volunteers, id, "signups"],
    queryFn: () => api<Signup[]>("GET", `/volunteers/${id}/signups`),
    enabled: row.isSuccess,
  });
  const titles = useShiftTitles();
  const [error, setError] = useState<unknown>(null);
  if (row.isPending) return <Loading />;
  if (row.isError) return <ErrorAlert testid={`${P}-alert`} error={row.error} />;
  const v = row.data;
  return (
    <>
      <PageHeader
        eyebrow="Volunteer"
        title={v.fullName}
        actions={
          <>
            <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/${P}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="secondary" onClick={() => navigate(`/signups/new?volunteerId=${id}`)}>
              Sign up for a shift
            </Button>
            <DeleteButton
              path={P}
              what={v.fullName}
              onDelete={async () => {
                setError(null);
                try {
                  await api("DELETE", `/volunteers/${id}`);
                  dropFromLists(keys.volunteers, id);
                  navigate(`/${P}`);
                  queryClient.removeQueries({ queryKey: [...keys.volunteers, id] });
                  void invalidateAll();
                } catch (e) {
                  setError(e);
                }
              }}
            />
          </>
        }
      />
      <ErrorAlert testid={`${P}-alert`} error={error} />
      <Card>
        <Detail
          path={P}
          items={[
            { label: "Id", value: v.id },
            { label: "Full name", value: v.fullName },
            { label: "Phone", value: v.phone },
            { label: "Email", value: v.email ?? "" },
            { label: "User name", value: v.userName },
            { label: "Shift count", value: String(v.shiftCount) },
            { label: "Shifts", value: <Chips items={titles(v.shiftIds)} /> },
          ]}
        />
      </Card>
      <h2 className="app-section-title">Sign-ups</h2>
      {signups.isPending ? <Loading rows={2} /> : signups.isError ? null : <ChildSignups rows={signups.data} omit="volunteerId" caption="Sign-ups" />}
    </>
  );
}

export function VolunteerForm({ id }: { id?: string }) {
  const key = id ?? "new";
  const row = useQuery({
    queryKey: [...keys.volunteers, id],
    queryFn: () => api<Volunteer>("GET", `/volunteers/${id}`),
    enabled: !!id,
  });
  const draft = volunteerDrafts((s) => s.drafts[key]);
  const { init, set, clear } = volunteerDrafts.getState();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>("");

  useEffect(() => {
    if (!id) init(key, { fullName: "", phone: "", email: "", userName: "" });
    else if (row.data) {
      const v = row.data;
      init(key, { fullName: v.fullName, phone: v.phone, email: v.email ?? "", userName: v.userName });
    }
  }, [id, key, row.data, init]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      id ? api<Volunteer>("PATCH", `/volunteers/${id}`, body) : api<Volunteer>("POST", "/volunteers", body),
    onSuccess: async (saved) => {
      queryClient.setQueryData([...keys.volunteers, saved.id], saved);
      clear(key);
      await invalidateAll();
      navigate(`/${P}/${saved.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  if (id && row.isPending) return <Loading />;
  if (id && row.isError) return <ErrorAlert testid={`${P}-alert`} error={row.error} />;
  const values = draft ?? {};

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const body = { ...values, email: values.email ?? "" };
    const result = (id ? volunteerUpdate : volunteerCreate).safeParse(body);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    save.mutate(result.data);
  }

  return (
    <>
      <PageHeader eyebrow="Volunteers" title={id ? "Edit volunteer" : "New volunteer"} />
      <Card>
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
                Back
              </Button>
            </>
          }
        >
          {FIELDS.map((f) => (
            <TextField
              key={f}
              id={`${P}-field-${f}`}
              data-testid={`${P}-field-${f}`}
              label={LABELS[f]}
              type={f === "email" ? "email" : "text"}
              hint={f === "email" ? "Optional" : f === "userName" ? "The name they sign in with" : undefined}
              value={values[f] ?? ""}
              error={errors[f]}
              onChange={(e) => set(key, f, e.target.value)}
            />
          ))}
        </Form>
      </Card>
    </>
  );
}
