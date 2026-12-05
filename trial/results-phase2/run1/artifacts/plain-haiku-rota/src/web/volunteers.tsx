import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { Button, ConfirmDialog, DescriptionList, Form, PageHeader, TextField } from "panel-frame-ui";
import { volunteerCreate, type Volunteer } from "../shared/volunteer.ts";
import {
  api,
  refreshAll,
  useShifts,
  useVolunteer,
  useVolunteerSignups,
  useVolunteers,
} from "./api.ts";
import { Empty, ErrorAlert, fieldErrorsOf, Loading, makeDraft, RowTable } from "./common.tsx";

export function VolunteerList() {
  const navigate = useNavigate();
  const q = useVolunteers();
  const rows = q.data ?? [];
  return (
    <>
      <PageHeader
        title="Volunteers"
        actions={
          <Button data-testid="volunteers-new" onClick={() => navigate("/volunteers/new")}>
            New
          </Button>
        }
      />
      <ErrorAlert testid="volunteers-alert" message={q.error?.message} />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? null : rows.length === 0 ? (
        <Empty testid="volunteers-empty" title="No volunteers yet" />
      ) : (
        <RowTable
          path="volunteers"
          caption="Volunteers"
          rows={rows}
          columns={[
            { key: "fullName", header: "Full name", cell: (r) => <Link to={`/volunteers/${r.id}`}>{r.fullName}</Link> },
            { key: "phone", header: "Phone" },
            { key: "email", header: "Email", cell: (r) => r.email ?? "" },
            { key: "userName", header: "User name" },
            { key: "shiftCount", header: "Shift count", cell: (r) => String(r.shiftCount) },
          ]}
        />
      )}
    </>
  );
}

export function VolunteerDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const q = useVolunteer(id);
  const signups = useVolunteerSignups(id);
  const shifts = useShifts("");
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/volunteers/${id}`),
    onSuccess: () => {
      void refreshAll();
      navigate("/volunteers");
    },
    onError: (e) => {
      setConfirming(false);
      setActionError(e.message);
    },
  });

  const v: Volunteer | undefined = q.data;
  const titles = new Map((shifts.data ?? []).map((s) => [s.id, s.title] as const));

  return (
    <>
      <PageHeader
        title={v ? v.fullName : "Volunteer"}
        actions={
          v ? (
            <>
              <Button variant="secondary" data-testid="volunteers-edit" onClick={() => navigate(`/volunteers/${id}/edit`)}>
                Edit
              </Button>
              <Button variant="danger" data-testid="volunteers-delete" onClick={() => setConfirming(true)}>
                Delete
              </Button>
            </>
          ) : null
        }
      />
      <ErrorAlert testid="volunteers-alert" message={actionError ?? q.error?.message} />
      {q.isPending ? <Loading /> : null}
      {v ? (
        <>
          <DescriptionList
            data-testid="volunteers-detail"
            items={[
              { label: "Id", value: v.id },
              { label: "Full name", value: v.fullName },
              { label: "Phone", value: v.phone },
              { label: "Email", value: v.email ?? "" },
              { label: "User name", value: v.userName },
              { label: "Shift count", value: String(v.shiftCount) },
              { label: "Shifts", value: v.shifts.map((s) => s.title).join(", ") },
            ]}
          />
          <h2>Sign-ups</h2>
          {signups.data && signups.data.length === 0 ? (
            <Empty testid="signups-empty" title="No sign-ups yet" />
          ) : signups.data ? (
            <RowTable
              path="signups"
              caption="Sign-ups"
              rows={signups.data}
              columns={[
                {
                  key: "shiftId",
                  header: "Shift",
                  cell: (r) => <Link to={`/signups/${r.id}`}>{titles.get(r.shiftId) ?? r.shiftId}</Link>,
                },
                { key: "status", header: "Status" },
              ]}
            />
          ) : null}
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title="Delete this volunteer?"
            description="Their sign-ups are removed too."
            confirmLabel="Delete"
            confirmVariant="danger"
            onConfirm={() => remove.mutate()}
            confirmButtonProps={{ "data-testid": "volunteers-confirm-delete" }}
          />
        </>
      ) : null}
    </>
  );
}

const useVolunteerDraft = makeDraft({ fullName: "", phone: "", email: "", userName: "" });

export function VolunteerForm() {
  const { id = "" } = useParams();
  const editing = id !== "";
  const navigate = useNavigate();
  const existing = useVolunteer(id);
  const values = useVolunteerDraft((s) => s.values);
  const setField = useVolunteerDraft((s) => s.set);
  const load = useVolunteerDraft((s) => s.load);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) load({ fullName: "", phone: "", email: "", userName: "" });
  }, [editing, load]);

  useEffect(() => {
    const v = existing.data;
    if (v) load({ fullName: v.fullName, phone: v.phone, email: v.email ?? "", userName: v.userName });
  }, [existing.data, load]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api<Volunteer>("PATCH", `/volunteers/${id}`, body)
        : api<Volunteer>("POST", "/volunteers", body),
    onSuccess: (row) => {
      void refreshAll();
      navigate(`/volunteers/${row.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const email = values.email.trim();
    const body = {
      fullName: values.fullName,
      phone: values.phone,
      userName: values.userName,
      email: email === "" ? (editing ? null : undefined) : email,
    };
    const parsed = volunteerCreate.safeParse(body);
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    save.mutate(body);
  }

  if (editing && existing.isPending) return <Loading />;

  return (
    <>
      <PageHeader title={editing ? "Edit volunteer" : "New volunteer"} />
      <ErrorAlert testid="volunteers-alert" message={existing.error?.message} />
      {existing.isError ? null : (
        <Form
          data-testid="volunteers-form"
          busy={save.isPending}
          error={formError ? <span data-testid="volunteers-form-error">{formError}</span> : undefined}
          onSubmit={submit}
          actions={
            <Button type="submit" data-testid="volunteers-submit">
              {editing ? "Save" : "Create"}
            </Button>
          }
        >
          <TextField
            label="Full name"
            id="volunteers-field-fullName"
            data-testid="volunteers-field-fullName"
            value={values.fullName}
            error={fieldErrors.fullName}
            onChange={(e) => setField("fullName", e.target.value)}
          />
          <TextField
            label="Phone"
            id="volunteers-field-phone"
            data-testid="volunteers-field-phone"
            value={values.phone}
            error={fieldErrors.phone}
            onChange={(e) => setField("phone", e.target.value)}
          />
          <TextField
            label="Email"
            type="email"
            id="volunteers-field-email"
            data-testid="volunteers-field-email"
            value={values.email}
            error={fieldErrors.email}
            onChange={(e) => setField("email", e.target.value)}
          />
          <TextField
            label="User name"
            id="volunteers-field-userName"
            data-testid="volunteers-field-userName"
            value={values.userName}
            error={fieldErrors.userName}
            onChange={(e) => setField("userName", e.target.value)}
          />
        </Form>
      )}
    </>
  );
}
