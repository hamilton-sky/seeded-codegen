import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Card, EmptyState, FilterBar, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { fieldErrors } from "../../shared/errors.ts";
import { signupCreate } from "../../shared/signups.ts";
import { api, invalidateAll, keys, queryClient, type Signup } from "../api.ts";
import { Detail, ErrorAlert, Loading, NewButton, RowTable } from "../common.tsx";
import { Link, navigate, useLocation } from "../router.tsx";
import { signupDrafts, signupFilters } from "../stores.ts";
import { signupColumns, useShifts, useVolunteers } from "./signupsTable.tsx";

const P = "signups";
const FILTERS = [
  { param: "shiftId", label: "Shift" },
  { param: "volunteerId", label: "Volunteer" },
  { param: "status", label: "Status" },
] as const;

export function SignupList() {
  const { search } = useLocation();
  const applied = new URLSearchParams();
  for (const f of FILTERS) {
    const v = search.get(f.param);
    if (v) applied.set(f.param, v);
  }
  const qs = applied.toString();
  const list = useQuery({ queryKey: [...keys.signups, "list", qs], queryFn: () => api<Signup[]>("GET", `/signups${qs ? "?" + qs : ""}`) });
  const shifts = useShifts();
  const volunteers = useVolunteers();
  const draft = signupFilters((s) => s.draft);
  const { setField, load } = signupFilters.getState();

  useEffect(() => {
    load(Object.fromEntries(FILTERS.map((f) => [f.param, search.get(f.param) ?? ""])));
  }, [qs, load]); // eslint-disable-line react-hooks/exhaustive-deps

  function apply(e: React.FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const f of FILTERS) {
      const v = (draft[f.param] ?? "").trim();
      if (v) next.set(f.param, v);
    }
    const s = next.toString();
    navigate(`/${P}${s ? "?" + s : ""}`);
  }

  function clearFilters() {
    load({});
    navigate(`/${P}`);
  }

  return (
    <>
      <PageHeader title="Sign-ups" description="Who is on which shift, and who signed them up." actions={<NewButton path={P} />} />
      <FilterBar
        label="Filter sign-ups"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="quiet" data-testid={`${P}-clear-filters`} onClick={clearFilters}>
              Clear
            </Button>
          </>
        }
      >
        {FILTERS.map((f) => (
          <TextField
            key={f.param}
            id={`${P}-filter-${f.param}`}
            data-testid={`${P}-filter-${f.param}`}
            label={f.label}
            placeholder={f.param === "status" ? "confirmed or cancelled" : "Id"}
            value={draft[f.param] ?? ""}
            onChange={(e) => setField(f.param, e.target.value)}
          />
        ))}
      </FilterBar>
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorAlert testid={`${P}-alert`} error={list.error} />
      ) : list.data.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          {qs ? (
            <EmptyState
              title="No sign-ups match these filters"
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState title="No sign-ups yet" description="Sign a volunteer up for a shift." action={<NewButton path={P} />} />
          )}
        </div>
      ) : (
        <Card>
          <RowTable path={P} caption="Sign-ups" columns={signupColumns(shifts.data, volunteers.data)} rows={list.data} />
        </Card>
      )}
    </>
  );
}

export function SignupDetail({ id }: { id: string }) {
  const row = useQuery({ queryKey: [...keys.signups, id], queryFn: () => api<Signup>("GET", `/signups/${id}`) });
  const shifts = useShifts();
  const volunteers = useVolunteers();
  const [error, setError] = useState<unknown>(null);
  const cancel = useMutation({
    mutationFn: () => api<Signup>("POST", `/signups/${id}/cancel`),
    onMutate: () => setError(null),
    onSuccess: async (saved) => {
      queryClient.setQueryData([...keys.signups, id], saved);
      await invalidateAll();
    },
    onError: (e) => setError(e),
  });
  if (row.isPending) return <Loading />;
  if (row.isError) return <ErrorAlert testid={`${P}-alert`} error={row.error} />;
  const s = row.data;
  const shift = shifts.data?.find((x) => x.id === s.shiftId);
  const volunteer = volunteers.data?.find((x) => x.id === s.volunteerId);
  return (
    <>
      <PageHeader
        eyebrow="Sign-up"
        title={`${volunteer?.fullName ?? "Volunteer"} on ${shift?.title ?? "a shift"}`}
        actions={
          <Button variant="secondary" data-testid={`${P}-action-cancel`} disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel
          </Button>
        }
      />
      <ErrorAlert testid={`${P}-alert`} error={error} />
      <Card>
        <Detail
          path={P}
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
      </Card>
    </>
  );
}

export function SignupForm() {
  const { search } = useLocation();
  const shifts = useShifts();
  const volunteers = useVolunteers();
  const draft = signupDrafts((s) => s.drafts.new);
  const { init, set, clear } = signupDrafts.getState();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  useEffect(() => {
    init("new", { shiftId: search.get("shiftId") ?? "", volunteerId: search.get("volunteerId") ?? "" });
  }, [init]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: (body: unknown) => api<Signup>("POST", "/signups", body),
    onSuccess: async (saved) => {
      queryClient.setQueryData([...keys.signups, saved.id], saved);
      clear("new");
      await invalidateAll();
      navigate(`/${P}/${saved.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  const values = draft ?? {};
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const result = signupCreate.safeParse({ shiftId: values.shiftId ?? "", volunteerId: values.volunteerId ?? "" });
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    save.mutate(result.data);
  }

  return (
    <>
      <PageHeader eyebrow="Sign-ups" title="New sign-up" description="Pick a shift and who will work it." />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={save.isPending}
          error={formError ? <span data-testid={`${P}-form-error`}>{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending}>
                Create
              </Button>
              <Button type="button" variant="quiet" onClick={() => navigate(`/${P}`)}>
                Back
              </Button>
            </>
          }
        >
          <SelectField
            id={`${P}-field-shiftId`}
            data-testid={`${P}-field-shiftId`}
            label="Shift"
            value={values.shiftId ?? ""}
            error={errors.shiftId}
            onChange={(e) => set("new", "shiftId", e.target.value)}
          >
            <option value=""></option>
            {(shifts.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </SelectField>
          <SelectField
            id={`${P}-field-volunteerId`}
            data-testid={`${P}-field-volunteerId`}
            label="Volunteer"
            value={values.volunteerId ?? ""}
            error={errors.volunteerId}
            onChange={(e) => set("new", "volunteerId", e.target.value)}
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
