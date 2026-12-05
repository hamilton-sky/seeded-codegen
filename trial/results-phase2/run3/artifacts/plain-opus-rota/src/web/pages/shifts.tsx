import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Card, FilterBar, Form, PageHeader, TextField } from "panel-frame-ui";
import { checkShiftTimes, shiftCreate, shiftFields, type Shift } from "../../shared/shifts.ts";
import type { Signup } from "../../shared/signups.ts";
import { z } from "zod";
import { api, errorText, invalidateAll, keys, queryClient, useShifts, useVolunteers } from "../api.ts";
import { DataTable, DeleteControl, Detail, Empty, Input, Loading, PageAlert, StatusBadge, issuesToErrors, toNumber, type FieldErrors } from "../kit.tsx";
import { Link, navigate, useLocation } from "../router.tsx";
import { useSession, useShiftDraft, useShiftFilters, type ShiftDraft, type ShiftFilters } from "../stores.ts";
import { SignupsTable } from "./signups.tsx";

const P = "shifts";

const PARAMS: [keyof ShiftFilters, string][] = [
  ["status", "status"],
  ["startsFrom", "startsAt.gte"],
  ["startsTo", "startsAt.lt"],
  ["spotsMin", "spotsLeft.gte"],
  ["spotsMax", "spotsLeft.lte"],
];

/** Lets people type a date or a zone-less time in a filter: read as UTC. */
function normTime(v: string): string {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return `${t}T00:00:00Z`;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) return `${t.replace(" ", "T")}Z`;
  return t;
}

export function shiftColumns() {
  return [
    { key: "title", cell: (s: Shift) => <Link to={`/ui/shifts/${s.id}`}>{s.title}</Link> },
    { key: "startsAt" },
    { key: "endsAt" },
    { key: "cap", align: "end" as const },
    { key: "filled", align: "end" as const },
    { key: "spotsLeft", align: "end" as const },
    { key: "status", cell: (s: Shift) => <StatusBadge status={s.status} /> },
  ];
}

export function ShiftsList() {
  const { search } = useLocation();
  const applied = new URLSearchParams();
  for (const [, param] of PARAMS) {
    const v = search.get(param);
    if (v) applied.set(param, v);
  }
  const qs = applied.toString();
  const q = useShifts(qs);
  const { values, set } = useShiftFilters();
  useEffect(() => {
    const next: Partial<ShiftFilters> = {};
    for (const [k, param] of PARAMS) next[k] = search.get(param) ?? "";
    set(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs]);

  function apply(e: FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const [k, param] of PARAMS) {
      let v = values[k].trim();
      if (!v) continue;
      if (k === "status") v = v.toLowerCase();
      if (k === "startsFrom" || k === "startsTo") v = normTime(v);
      next.set(param, v);
    }
    navigate(`/ui/shifts${next.toString() ? `?${next}` : ""}`);
  }
  function clear() {
    useShiftFilters.getState().reset();
    navigate("/ui/shifts");
  }
  const filter = (k: keyof ShiftFilters, id: string, lbl: string, hint?: string) => (
    <TextField
      id={`${P}-filter-${id}`}
      data-testid={`${P}-filter-${id}`}
      label={lbl}
      hint={hint}
      value={values[k]}
      onChange={(e) => set({ [k]: e.target.value })}
    />
  );

  return (
    <>
      <PageHeader
        title="Shifts"
        description="Sorting, Saturday distribution and van runs, in time order."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate("/ui/shifts/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter shifts"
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
        {filter("status", "status", "Status")}
        {filter("startsFrom", "startsAt-min", "Starts at from")}
        {filter("startsTo", "startsAt-max", "Starts at to")}
        {filter("spotsMin", "spotsLeft-min", "Spots left from")}
        {filter("spotsMax", "spotsLeft-max", "Spots left to")}
      </FilterBar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <PageAlert path={P} message={errorText(q.error)} />
      ) : q.data.length === 0 ? (
        qs ? (
          <Empty
            path={P}
            title="No shifts match these filters"
            action={
              <Button variant="secondary" onClick={clear}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <Empty path={P} title="No shifts yet" description="A coordinator adds shifts for volunteers to pick." />
        )
      ) : (
        <DataTable path={P} caption="Shifts" rows={q.data} columns={shiftColumns()} />
      )}
    </>
  );
}

const shiftEditSchema = z.object(shiftFields).superRefine((v, ctx) => {
  const problem = checkShiftTimes(v.startsAt, v.endsAt);
  if (problem) ctx.addIssue({ code: "custom", path: [problem.field], message: problem.message });
});

function ShiftForm({
  values,
  set,
  id,
  onDone,
}: {
  values: ShiftDraft;
  set: (p: Partial<ShiftDraft>) => void;
  id?: string;
  onDone?: () => void;
}) {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (body: unknown) => (id ? api<Shift>("PATCH", `/shifts/${id}`, body) : api<Shift>("POST", "/shifts", body)),
    onSuccess: (row) => {
      queryClient.setQueryData(keys.shift(row.id), row);
      void invalidateAll();
      onDone?.();
      navigate(`/ui/shifts/${row.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const input = { title: values.title, startsAt: values.startsAt, endsAt: values.endsAt, cap: toNumber(values.cap) };
    const parsed = (id ? shiftEditSchema : shiftCreate).safeParse(input);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error));
      return;
    }
    setErrors({});
    mutation.mutate(parsed.data);
  }
  const timeHint = "With a time zone, like 2031-05-03T09:00:00Z";
  return (
    <Card>
      <Form
        noValidate
        busy={mutation.isPending}
        error={formError ? <span data-testid={`${P}-form-error`}>{formError}</span> : undefined}
        onSubmit={submit}
        actions={
          <Button type="submit" data-testid={`${P}-submit`} disabled={mutation.isPending}>
            {id ? "Save" : "Create"}
          </Button>
        }
      >
        <Input path={P} field="title" value={values.title} onChange={(v) => set({ title: v })} error={errors.title} />
        <Input path={P} field="startsAt" value={values.startsAt} onChange={(v) => set({ startsAt: v })} error={errors.startsAt} hint={timeHint} />
        <Input path={P} field="endsAt" value={values.endsAt} onChange={(v) => set({ endsAt: v })} error={errors.endsAt} hint={timeHint} />
        <Input path={P} field="cap" value={values.cap} onChange={(v) => set({ cap: v })} error={errors.cap} hint="How many people, 1 to 50" />
      </Form>
    </Card>
  );
}

export function ShiftNew() {
  const { values, set, reset } = useShiftDraft();
  return (
    <>
      <PageHeader title="New shift" />
      <ShiftForm values={values} set={set} onDone={reset} />
    </>
  );
}

function useShift(id: string) {
  return useQuery({ queryKey: keys.shift(id), queryFn: () => api<Shift>("GET", `/shifts/${id}`) });
}

export function ShiftEdit({ id }: { id: string }) {
  const q = useShift(id);
  const [values, setValues] = useState<ShiftDraft | null>(null);
  useEffect(() => {
    if (q.data && !values) {
      setValues({ title: q.data.title, startsAt: q.data.startsAt, endsAt: q.data.endsAt, cap: String(q.data.cap) });
    }
  }, [q.data, values]);
  return (
    <>
      <PageHeader title="Edit shift" />
      {q.isError ? (
        <PageAlert path={P} message={errorText(q.error)} />
      ) : !values ? (
        <Loading />
      ) : (
        <ShiftForm id={id} values={values} set={(p) => setValues({ ...values, ...p })} />
      )}
    </>
  );
}

export function ShiftDetail({ id }: { id: string }) {
  const q = useShift(id);
  const signups = useQuery({
    queryKey: keys.shiftSignups(id),
    queryFn: () => api<Signup[]>("GET", `/shifts/${id}/signups`),
    enabled: q.isSuccess,
  });
  const volunteers = useVolunteers();
  const userId = useSession((s) => s.userId);
  const me = volunteers.data?.find((v) => v.userName === userId);
  const [actionError, setActionError] = useState<string | null>(null);
  const onError = (e: unknown) => setActionError(errorText(e));
  const refreshOthers = () =>
    queryClient.invalidateQueries({
      predicate: (query) => !(query.queryKey[0] === "shifts" && query.queryKey[1] === "one" && query.queryKey[2] === id),
    });

  const cancel = useMutation({
    mutationFn: () => api<Shift>("POST", `/shifts/${id}/cancel`),
    onMutate: () => setActionError(null),
    onSuccess: (row) => {
      queryClient.setQueryData(keys.shift(id), row);
      void refreshOthers();
    },
    onError,
  });
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/shifts/${id}`),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: keys.shift(id) });
      void invalidateAll();
      navigate("/ui/shifts");
    },
    onError,
  });
  const signMeUp = useMutation({
    mutationFn: () => api<Signup>("POST", "/signups", { shiftId: id, volunteerId: me?.id }),
    onMutate: () => setActionError(null),
    onSuccess: () => void invalidateAll(),
    onError,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <PageAlert path={P} message={errorText(q.error)} />;
  const s = q.data;
  return (
    <>
      <PageHeader
        eyebrow="Shift"
        title={s.title}
        description={`${s.startsAt} → ${s.endsAt}`}
        actions={
          <>
            {me && s.status === "open" ? (
              <Button variant="primary" disabled={signMeUp.isPending} onClick={() => signMeUp.mutate()}>
                Sign me up
              </Button>
            ) : null}
            <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/ui/shifts/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="secondary" data-testid={`${P}-action-cancel`} disabled={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel
            </Button>
            <DeleteControl path={P} what="this shift" busy={del.isPending} onConfirm={() => del.mutate()} />
          </>
        }
      />
      <PageAlert path={P} message={actionError} />
      <Card>
        <Detail
          path={P}
          items={[
            ["Id", s.id],
            ["Title", s.title],
            ["Starts at", s.startsAt],
            ["Ends at", s.endsAt],
            ["Cap", String(s.cap)],
            ["Filled", String(s.filled)],
            ["Spots left", String(s.spotsLeft)],
            ["Status", s.status],
          ]}
        />
      </Card>
      <h2 className="app-section-title">Sign-ups</h2>
      {signups.isPending ? (
        <Loading />
      ) : signups.isError ? (
        <PageAlert path="signups" message={errorText(signups.error)} />
      ) : signups.data.length === 0 ? (
        <Empty path="signups" title="Nobody has signed up yet" />
      ) : (
        <SignupsTable rows={signups.data} hide="shiftId" />
      )}
    </>
  );
}
