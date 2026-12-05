import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { Button, DescriptionList, Form, PageHeader, SelectField } from "panel-frame-ui";
import { signupCreate, type Signup } from "../shared/signup.ts";
import { api, refreshAll, useShifts, useSignup, useSignups, useVolunteers } from "./api.ts";
import { Empty, ErrorAlert, fieldErrorsOf, Loading, makeDraft, queryOf, RowTable } from "./common.tsx";

const useSignupFilters = makeDraft({ shiftId: "", volunteerId: "", status: "" });

export function SignupList() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const values = useSignupFilters((s) => s.values);
  const setField = useSignupFilters((s) => s.set);
  const load = useSignupFilters((s) => s.load);

  const applied = {
    shiftId: params.get("shiftId") ?? "",
    volunteerId: params.get("volunteerId") ?? "",
    status: params.get("status") ?? "",
  };
  const search = queryOf(applied);
  const q = useSignups(search);
  const shifts = useShifts("");
  const volunteers = useVolunteers();
  const titles = new Map((shifts.data ?? []).map((s) => [s.id, s.title] as const));
  const names = new Map((volunteers.data ?? []).map((v) => [v.id, v.fullName] as const));

  useEffect(() => {
    load(applied);
    // Re-sync the draft when the applied filters change in the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, load]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setParams(queryOf({ ...values }));
  }

  function clear() {
    load({ shiftId: "", volunteerId: "", status: "" });
    setParams({});
  }

  const rows = q.data ?? [];
  return (
    <>
      <PageHeader
        title="Sign-ups"
        actions={
          <Button data-testid="signups-new" onClick={() => navigate("/signups/new")}>
            New
          </Button>
        }
      />
      <Form
        role="search"
        aria-label="Find sign-ups"
        data-testid="signups-filters"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="quiet" data-testid="signups-clear-filters" onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        <SelectField
          label="Shift"
          id="signups-filter-shiftId"
          data-testid="signups-filter-shiftId"
          value={values.shiftId}
          onChange={(e) => setField("shiftId", e.target.value)}
        >
          <option value="">Any</option>
          {(shifts.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Volunteer"
          id="signups-filter-volunteerId"
          data-testid="signups-filter-volunteerId"
          value={values.volunteerId}
          onChange={(e) => setField("volunteerId", e.target.value)}
        >
          <option value="">Any</option>
          {(volunteers.data ?? []).map((v) => (
            <option key={v.id} value={v.id}>
              {v.fullName}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Status"
          id="signups-filter-status"
          data-testid="signups-filter-status"
          value={values.status}
          onChange={(e) => setField("status", e.target.value)}
        >
          <option value="">Any</option>
          <option value="confirmed">confirmed</option>
          <option value="cancelled">cancelled</option>
        </SelectField>
      </Form>
      <ErrorAlert testid="signups-alert" message={q.error?.message} />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? null : rows.length === 0 ? (
        <Empty testid="signups-empty" title="No sign-ups match">
          Change the filters, or clear them to see every sign-up.
        </Empty>
      ) : (
        <RowTable
          path="signups"
          caption="Sign-ups"
          rows={rows}
          columns={[
            {
              key: "shiftId",
              header: "Shift",
              cell: (r) => <Link to={`/signups/${r.id}`}>{titles.get(r.shiftId) ?? r.shiftId}</Link>,
            },
            { key: "volunteerId", header: "Volunteer", cell: (r) => names.get(r.volunteerId) ?? r.volunteerId },
            { key: "status", header: "Status" },
            { key: "signedUpBy", header: "Signed up by" },
          ]}
        />
      )}
    </>
  );
}

const useSignupDraft = makeDraft({ shiftId: "", volunteerId: "" });

export function SignupForm() {
  const navigate = useNavigate();
  const shifts = useShifts("");
  const volunteers = useVolunteers();
  const values = useSignupDraft((s) => s.values);
  const setField = useSignupDraft((s) => s.set);
  const load = useSignupDraft((s) => s.load);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    load({ shiftId: "", volunteerId: "" });
  }, [load]);

  const create = useMutation({
    mutationFn: (body: { shiftId: string; volunteerId: string }) => api<Signup>("POST", "/signups", body),
    onSuccess: (row) => {
      void refreshAll();
      navigate(`/signups/${row.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = signupCreate.safeParse(values);
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    create.mutate(parsed.data);
  }

  return (
    <>
      <PageHeader title="New sign-up" />
      <Form
        data-testid="signups-form"
        busy={create.isPending}
        error={formError ? <span data-testid="signups-form-error">{formError}</span> : undefined}
        onSubmit={submit}
        actions={
          <Button type="submit" data-testid="signups-submit">
            Create
          </Button>
        }
      >
        <SelectField
          label="Shift"
          id="signups-field-shiftId"
          data-testid="signups-field-shiftId"
          value={values.shiftId}
          error={fieldErrors.shiftId}
          onChange={(e) => setField("shiftId", e.target.value)}
        >
          <option value="" />
          {(shifts.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Volunteer"
          id="signups-field-volunteerId"
          data-testid="signups-field-volunteerId"
          value={values.volunteerId}
          error={fieldErrors.volunteerId}
          onChange={(e) => setField("volunteerId", e.target.value)}
        >
          <option value="" />
          {(volunteers.data ?? []).map((v) => (
            <option key={v.id} value={v.id}>
              {v.fullName}
            </option>
          ))}
        </SelectField>
      </Form>
    </>
  );
}

export function SignupDetail() {
  const { id = "" } = useParams();
  const q = useSignup(id);
  const shifts = useShifts("");
  const volunteers = useVolunteers();
  const [actionError, setActionError] = useState<string | null>(null);

  const cancel = useMutation({
    mutationFn: () => api<Signup>("POST", `/signups/${id}/cancel`),
    onSuccess: () => {
      setActionError(null);
      void refreshAll();
    },
    onError: (e) => setActionError(e.message),
  });

  const s = q.data;
  const shift = (shifts.data ?? []).find((x) => x.id === s?.shiftId);
  const volunteer = (volunteers.data ?? []).find((x) => x.id === s?.volunteerId);

  return (
    <>
      <PageHeader
        title="Sign-up"
        actions={
          s && s.status === "confirmed" ? (
            <Button
              variant="secondary"
              data-testid="signups-action-cancel"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate()}
            >
              Cancel sign-up
            </Button>
          ) : null
        }
      />
      <ErrorAlert testid="signups-alert" message={actionError ?? q.error?.message} />
      {q.isPending ? <Loading /> : null}
      {s ? (
        <DescriptionList
          data-testid="signups-detail"
          items={[
            { label: "Id", value: s.id },
            { label: "Shift", value: shift ? <Link to={`/shifts/${shift.id}`}>{shift.title}</Link> : s.shiftId },
            {
              label: "Volunteer",
              value: volunteer ? <Link to={`/volunteers/${volunteer.id}`}>{volunteer.fullName}</Link> : s.volunteerId,
            },
            { label: "Status", value: s.status },
            { label: "Signed up by", value: s.signedUpBy },
          ]}
        />
      ) : null}
    </>
  );
}
