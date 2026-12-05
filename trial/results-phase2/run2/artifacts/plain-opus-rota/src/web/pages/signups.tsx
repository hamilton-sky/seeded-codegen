import { useEffect, useState, type FormEvent } from "react";
import { useMutation, type UseQueryResult } from "@tanstack/react-query";
import { Button, FilterBar, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { create } from "zustand";
import { signupCreateSchema, type Signup } from "../../shared/signups.ts";
import { zodFieldErrors } from "../../shared/errors.ts";
import { api, ApiError, errorMessage, invalidateAll, queryClient } from "../lib/api.ts";
import { useShifts, useSignup, useSignups, useVolunteers } from "../lib/queries.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { useSession } from "../lib/session.ts";
import { DataTable, Detail, Empty, Loading, PageAlert, RowLink, StatusBadge, label, type Column } from "../components.tsx";

const P = "signups";

/** Names of shifts and volunteers, for showing references by their display value. */
function useNames() {
  const shifts = useShifts();
  const volunteers = useVolunteers();
  const shiftName = new Map((shifts.data ?? []).map((s) => [s.id, s.title]));
  const volunteerName = new Map((volunteers.data ?? []).map((v) => [v.id, v.fullName]));
  return {
    pending: shifts.isPending || volunteers.isPending,
    shifts: shifts.data ?? [],
    volunteers: volunteers.data ?? [],
    shiftName: (id: string) => shiftName.get(id) ?? id,
    volunteerName: (id: string) => volunteerName.get(id) ?? id,
  };
}

function signupColumns(names: ReturnType<typeof useNames>, hide?: "shiftId" | "volunteerId"): Column<Signup>[] {
  const all: Column<Signup>[] = [
    { key: "shiftId", header: "Shift", cell: (s) => names.shiftName(s.shiftId) },
    { key: "volunteerId", header: "Volunteer", cell: (s) => names.volunteerName(s.volunteerId) },
    { key: "status", header: label("status"), cell: (s) => <StatusBadge status={s.status} /> },
    { key: "signedUpBy", header: label("signedUpBy"), cell: (s) => s.signedUpBy },
  ];
  const cols = all.filter((c) => c.key !== hide);
  const first = cols[0]!;
  cols[0] = { ...first, cell: (s) => <RowLink href={`/ui/${P}/${s.id}`}>{first.cell(s)}</RowLink> };
  return cols;
}

type Filters = { shiftId: string; volunteerId: string; status: string };
const EMPTY: Filters = { shiftId: "", volunteerId: "", status: "" };
const useFilterDraft = create<{ draft: Filters; set: (f: Partial<Filters>) => void; reset: (f: Filters) => void }>((set) => ({
  draft: EMPTY,
  set: (f) => set((s) => ({ draft: { ...s.draft, ...f } })),
  reset: (f) => set({ draft: f }),
}));

export function SignupsList() {
  const { search } = useLocation();
  const applied: Filters = {
    shiftId: search.get("shiftId") ?? "",
    volunteerId: search.get("volunteerId") ?? "",
    status: search.get("status") ?? "",
  };
  const filtered = Object.values(applied).some((v) => v !== "");
  const list = useSignups(applied);
  const names = useNames();
  const { draft, set, reset } = useFilterDraft();
  const qs = search.toString();
  useEffect(() => {
    reset(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(draft)) if (v.trim()) q.set(k, v.trim());
    const s = q.toString();
    navigate(`/ui/${P}${s ? `?${s}` : ""}`);
  };
  const clear = () => {
    reset(EMPTY);
    navigate(`/ui/${P}`);
  };

  return (
    <>
      <PageHeader
        title="Sign-ups"
        description="Who is on which shift. Cancelled sign-ups free the spot again."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate(`/ui/${P}/new`)}>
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
            <Button variant="quiet" data-testid={`${P}-clear-filters`} onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        {(["shiftId", "volunteerId", "status"] as const).map((f) => (
          <TextField
            key={f}
            id={`${P}-filter-${f}`}
            data-testid={`${P}-filter-${f}`}
            label={f === "shiftId" ? "Shift" : f === "volunteerId" ? "Volunteer" : label(f)}
            placeholder={f === "status" ? "confirmed or cancelled" : "Id"}
            value={draft[f]}
            onChange={(e) => set({ [f]: e.target.value })}
          />
        ))}
      </FilterBar>
      {list.isPending || names.pending ? (
        <Loading />
      ) : list.isError ? (
        <PageAlert testId={`${P}-alert`} message={errorMessage(list.error)} />
      ) : list.data.length === 0 ? (
        filtered ? (
          <Empty
            testId={`${P}-empty`}
            title="No sign-ups match these filters"
            action={
              <Button variant="secondary" onClick={clear}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <Empty testId={`${P}-empty`} title="No sign-ups yet" description="Pick a shift and sign up." />
        )
      ) : (
        <DataTable path={P} caption="Sign-ups" columns={signupColumns(names)} rows={list.data} />
      )}
    </>
  );
}

/** A parent's sign-ups on its detail page, without the column of the parent. */
export function SignupChildTable({ query, hide }: { query: UseQueryResult<Signup[]>; hide: "shiftId" | "volunteerId" }) {
  const names = useNames();
  if (query.isPending || names.pending) return <Loading rows={2} />;
  if (query.isError) return <PageAlert testId={`${P}-alert`} message={errorMessage(query.error)} />;
  if (query.data.length === 0) return <p className="app-muted">No sign-ups yet.</p>;
  return <DataTable path={P} caption="Sign-ups" columns={signupColumns(names, hide)} rows={query.data} />;
}

export function SignupNew() {
  const { search } = useLocation();
  const names = useNames();
  const { userId } = useSession();
  const mine = names.volunteers.find((v) => v.userName === userId);
  const [values, setValues] = useState<{ shiftId: string; volunteerId: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const current = values ?? { shiftId: search.get("shiftId") ?? "", volunteerId: search.get("volunteerId") ?? mine?.id ?? "" };

  const save = useMutation({
    mutationFn: (body: unknown) => api<Signup>("POST", `/${P}`, body),
    onSuccess: async (row) => {
      queryClient.setQueryData(["signups", "one", row.id], row);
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
    const parsed = signupCreateSchema.safeParse(current);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  };

  return (
    <>
      <PageHeader title="New sign-up" description="Volunteers sign themselves up; coordinators can sign up anyone." />
      <PageAlert testId={`${P}-alert`} message={authError} />
      <Form
        onSubmit={submit}
        noValidate
        busy={save.isPending}
        error={formError ? <span data-testid={`${P}-form-error`}>{formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending}>
              Create
            </Button>
            <Link className="pf-button pf-button-quiet" href={`/ui/${P}`}>
              Back
            </Link>
          </>
        }
      >
        <SelectField
          id={`${P}-field-shiftId`}
          data-testid={`${P}-field-shiftId`}
          label="Shift"
          value={current.shiftId}
          error={errors.shiftId}
          onChange={(e) => setValues({ ...current, shiftId: e.target.value })}
        >
          <option value=""></option>
          {names.shifts.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </SelectField>
        <SelectField
          id={`${P}-field-volunteerId`}
          data-testid={`${P}-field-volunteerId`}
          label="Volunteer"
          value={current.volunteerId}
          error={errors.volunteerId}
          onChange={(e) => setValues({ ...current, volunteerId: e.target.value })}
        >
          <option value=""></option>
          {names.volunteers.map((v) => (
            <option key={v.id} value={v.id}>
              {v.fullName}
            </option>
          ))}
        </SelectField>
      </Form>
    </>
  );
}

export function SignupDetail({ id }: { id: string }) {
  const one = useSignup(id);
  const names = useNames();
  const [alert, setAlert] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: () => api<Signup>("POST", `/${P}/${id}/cancel`),
    onMutate: () => setAlert(null),
    onSuccess: async (row) => {
      queryClient.setQueryData(["signups", "one", id], row);
      await invalidateAll();
    },
    onError: (e) => setAlert(errorMessage(e)),
  });

  if (one.isPending || names.pending) return <Loading />;
  if (one.isError) return <PageAlert testId={`${P}-alert`} message={errorMessage(one.error)} />;
  const s = one.data;
  return (
    <>
      <PageHeader
        eyebrow="Sign-up"
        title={`${names.volunteerName(s.volunteerId)} on ${names.shiftName(s.shiftId)}`}
        actions={
          <Button variant="secondary" data-testid={`${P}-action-cancel`} disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel
          </Button>
        }
      />
      <PageAlert testId={`${P}-alert`} message={alert} />
      <Detail
        testId={`${P}-detail`}
        items={[
          { label: "Id", value: s.id },
          { label: "Shift", value: <Link href={`/ui/shifts/${s.shiftId}`}>{names.shiftName(s.shiftId)}</Link> },
          { label: "Volunteer", value: <Link href={`/ui/volunteers/${s.volunteerId}`}>{names.volunteerName(s.volunteerId)}</Link> },
          { label: label("status"), value: s.status },
          { label: label("signedUpBy"), value: s.signedUpBy },
          { label: label("createdAt"), value: s.createdAt },
        ]}
      />
    </>
  );
}
