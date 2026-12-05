import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Card, FilterBar, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { signupCreate, type Signup } from "../../shared/signups.ts";
import { api, errorText, invalidateAll, keys, queryClient, useShifts, useSignups, useVolunteers } from "../api.ts";
import { DataTable, Detail, Empty, Loading, PageAlert, StatusBadge, issuesToErrors, type Column, type FieldErrors } from "../kit.tsx";
import { Link, navigate, useLocation } from "../router.tsx";
import { useSignupDraft, useSignupFilters } from "../stores.ts";

const P = "signups";

function useNames() {
  const shifts = useShifts();
  const volunteers = useVolunteers();
  const shiftName = (id: string) => shifts.data?.find((s) => s.id === id)?.title ?? id;
  const volunteerName = (id: string) => volunteers.data?.find((v) => v.id === id)?.fullName ?? id;
  return { shiftName, volunteerName, shifts, volunteers };
}

export function SignupsTable({ rows, hide }: { rows: Signup[]; hide?: "shiftId" | "volunteerId" }) {
  const { shiftName, volunteerName } = useNames();
  const columns: Column<Signup>[] = [
    { key: "id", cell: (s) => <Link to={`/ui/signups/${s.id}`}>{s.id}</Link> },
    { key: "shiftId", header: "Shift", cell: (s) => <Link to={`/ui/shifts/${s.shiftId}`}>{shiftName(s.shiftId)}</Link> },
    {
      key: "volunteerId",
      header: "Volunteer",
      cell: (s) => <Link to={`/ui/volunteers/${s.volunteerId}`}>{volunteerName(s.volunteerId)}</Link>,
    },
    { key: "status", cell: (s) => <StatusBadge status={s.status} /> },
    { key: "signedUpBy" },
  ];
  return <DataTable path={P} caption="Sign-ups" rows={rows} columns={columns.filter((c) => c.key !== hide)} />;
}

const FILTERS = ["shiftId", "volunteerId", "status"] as const;

export function SignupsList() {
  const { search } = useLocation();
  const applied = new URLSearchParams();
  for (const f of FILTERS) {
    const v = search.get(f);
    if (v) applied.set(f, v);
  }
  const qs = applied.toString();
  const q = useSignups(qs);
  const { values, set } = useSignupFilters();
  useEffect(() => {
    set({ shiftId: search.get("shiftId") ?? "", volunteerId: search.get("volunteerId") ?? "", status: search.get("status") ?? "" });
    // Sync the draft when the applied filters change (for example on back/forward).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs]);

  function apply(e: React.FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams();
    if (values.shiftId.trim()) next.set("shiftId", values.shiftId.trim());
    if (values.volunteerId.trim()) next.set("volunteerId", values.volunteerId.trim());
    if (values.status.trim()) next.set("status", values.status.trim().toLowerCase());
    navigate(`/ui/signups${next.toString() ? `?${next}` : ""}`);
  }
  function clear() {
    useSignupFilters.getState().reset();
    navigate("/ui/signups");
  }

  return (
    <>
      <PageHeader
        title="Sign-ups"
        description="Who is on which shift."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate("/ui/signups/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter sign-ups"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="quiet" data-testid={`${P}-clear-filters`} onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        <TextField id={`${P}-filter-shiftId`} data-testid={`${P}-filter-shiftId`} label="Shift" value={values.shiftId} onChange={(e) => set({ shiftId: e.target.value })} />
        <TextField id={`${P}-filter-volunteerId`} data-testid={`${P}-filter-volunteerId`} label="Volunteer" value={values.volunteerId} onChange={(e) => set({ volunteerId: e.target.value })} />
        <TextField id={`${P}-filter-status`} data-testid={`${P}-filter-status`} label="Status" value={values.status} onChange={(e) => set({ status: e.target.value })} />
      </FilterBar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <PageAlert path={P} message={errorText(q.error)} />
      ) : q.data.length === 0 ? (
        qs ? (
          <Empty
            path={P}
            title="No sign-ups match these filters"
            action={
              <Button variant="secondary" onClick={clear}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <Empty path={P} title="No sign-ups yet" description="Volunteers sign up for shifts here." />
        )
      ) : (
        <SignupsTable rows={q.data} />
      )}
    </>
  );
}

export function SignupNew() {
  const { values, set } = useSignupDraft();
  const { shifts, volunteers } = useNames();
  const { search } = useLocation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  useEffect(() => {
    const shiftId = search.get("shiftId");
    if (shiftId) set({ shiftId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const mutation = useMutation({
    mutationFn: (body: unknown) => api<Signup>("POST", "/signups", body),
    onSuccess: (row) => {
      queryClient.setQueryData(keys.signup(row.id), row);
      void invalidateAll();
      useSignupDraft.getState().reset();
      navigate(`/ui/signups/${row.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = signupCreate.safeParse(values);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error));
      return;
    }
    setErrors({});
    mutation.mutate(parsed.data);
  }
  const openShifts = (shifts.data ?? []).filter((s) => s.status === "open" || s.id === values.shiftId);
  return (
    <>
      <PageHeader title="New sign-up" />
      <Card>
        <Form
          noValidate
          busy={mutation.isPending}
          error={formError ? <span data-testid={`${P}-form-error`}>{formError}</span> : undefined}
          onSubmit={submit}
          actions={
            <Button type="submit" data-testid={`${P}-submit`} disabled={mutation.isPending}>
              Create
            </Button>
          }
        >
          <SelectField
            id={`${P}-field-shiftId`}
            data-testid={`${P}-field-shiftId`}
            label="Shift"
            value={values.shiftId}
            error={errors.shiftId}
            onChange={(e) => set({ shiftId: e.target.value })}
          >
            <option value=""></option>
            {openShifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </SelectField>
          <SelectField
            id={`${P}-field-volunteerId`}
            data-testid={`${P}-field-volunteerId`}
            label="Volunteer"
            value={values.volunteerId}
            error={errors.volunteerId}
            onChange={(e) => set({ volunteerId: e.target.value })}
          >
            <option value=""></option>
            {(volunteers.data ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.fullName}
              </option>
            ))}
          </SelectField>
        </Form>
      </Card>
    </>
  );
}

export function SignupDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: keys.signup(id), queryFn: () => api<Signup>("GET", `/signups/${id}`) });
  const { shiftName, volunteerName } = useNames();
  const [actionError, setActionError] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: () => api<Signup>("POST", `/signups/${id}/cancel`),
    onMutate: () => setActionError(null),
    onSuccess: (row) => {
      queryClient.setQueryData(keys.signup(id), row);
      void queryClient.invalidateQueries({ predicate: (query) => !(query.queryKey[1] === "one" && query.queryKey[2] === id) });
    },
    onError: (e) => setActionError(errorText(e)),
  });
  if (q.isPending) return <Loading />;
  if (q.isError) return <PageAlert path={P} message={errorText(q.error)} />;
  const s = q.data;
  return (
    <>
      <PageHeader
        eyebrow="Sign-up"
        title={`${volunteerName(s.volunteerId)} · ${shiftName(s.shiftId)}`}
        actions={
          <Button variant="danger" data-testid={`${P}-action-cancel`} disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel
          </Button>
        }
      />
      <PageAlert path={P} message={actionError} />
      <Card>
        <Detail
          path={P}
          items={[
            ["Id", s.id],
            ["Shift", <Link to={`/ui/shifts/${s.shiftId}`}>{shiftName(s.shiftId)}</Link>],
            ["Volunteer", <Link to={`/ui/volunteers/${s.volunteerId}`}>{volunteerName(s.volunteerId)}</Link>],
            ["Status", s.status],
            ["Signed up by", s.signedUpBy],
          ]}
        />
      </Card>
    </>
  );
}
