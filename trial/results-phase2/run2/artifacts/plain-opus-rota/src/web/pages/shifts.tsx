import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, FilterBar, Form, PageHeader, TextField } from "panel-frame-ui";
import { create } from "zustand";
import { shiftCreateSchema, shiftTimesProblem, shiftUpdateSchema, type Shift } from "../../shared/shifts.ts";
import type { Signup } from "../../shared/signups.ts";
import { zodFieldErrors } from "../../shared/errors.ts";
import { api, ApiError, errorMessage, invalidateAll, queryClient } from "../lib/api.ts";
import { useChildSignups, useShift, useShifts, useVolunteers } from "../lib/queries.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { useSession } from "../lib/session.ts";
import { DataTable, DeleteControl, Detail, Empty, Loading, PageAlert, RowLink, StatusBadge, label, show, type Column } from "../components.tsx";
import { SignupChildTable } from "./signups.tsx";

const P = "shifts";

export const shiftColumns: Column<Shift>[] = [
  { key: "title", header: label("title"), cell: (s) => <RowLink href={`/ui/${P}/${s.id}`}>{s.title}</RowLink> },
  { key: "startsAt", header: label("startsAt"), cell: (s) => s.startsAt },
  { key: "endsAt", header: label("endsAt"), cell: (s) => s.endsAt },
  { key: "cap", header: label("cap"), cell: (s) => show(s.cap) },
  { key: "filled", header: label("filled"), cell: (s) => show(s.filled) },
  { key: "spotsLeft", header: label("spotsLeft"), cell: (s) => show(s.spotsLeft) },
  { key: "status", header: label("status"), cell: (s) => <StatusBadge status={s.status} /> },
];

/** Lets people type `2031-05-03` or `2031-05-03T09:00` in a filter; the API wants a zone. */
function zonedFilter(v: string): string {
  const t = v.trim();
  if (!t) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return `${t}T00:00:00Z`;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) return `${t.replace(" ", "T")}Z`;
  return t;
}

type Filters = { status: string; startsFrom: string; startsTo: string; spotsFrom: string; spotsTo: string };
const EMPTY: Filters = { status: "", startsFrom: "", startsTo: "", spotsFrom: "", spotsTo: "" };
const PARAM: Record<keyof Filters, string> = {
  status: "status",
  startsFrom: "startsAt.gte",
  startsTo: "startsAt.lt",
  spotsFrom: "spotsLeft.gte",
  spotsTo: "spotsLeft.lte",
};
const useFilterDraft = create<{ draft: Filters; set: (f: Partial<Filters>) => void; reset: (f: Filters) => void }>((set) => ({
  draft: EMPTY,
  set: (f) => set((s) => ({ draft: { ...s.draft, ...f } })),
  reset: (f) => set({ draft: f }),
}));

export function ShiftsList() {
  const { search } = useLocation();
  const applied = Object.fromEntries(
    (Object.keys(PARAM) as (keyof Filters)[]).map((k) => [k, search.get(PARAM[k]) ?? ""]),
  ) as Filters;
  const params = Object.fromEntries((Object.keys(PARAM) as (keyof Filters)[]).map((k) => [PARAM[k], applied[k] || undefined]));
  const filtered = Object.values(applied).some((v) => v !== "");
  const list = useShifts(params);
  const { draft, set, reset } = useFilterDraft();
  const qs = search.toString();
  useEffect(() => {
    reset(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const q = new URLSearchParams();
    for (const k of Object.keys(PARAM) as (keyof Filters)[]) {
      const raw = k === "startsFrom" || k === "startsTo" ? zonedFilter(draft[k]) : draft[k].trim();
      if (raw) q.set(PARAM[k], raw);
    }
    const s = q.toString();
    navigate(`/ui/${P}${s ? `?${s}` : ""}`);
  };
  const clear = () => {
    reset(EMPTY);
    navigate(`/ui/${P}`);
  };

  const filterField = (k: keyof Filters, id: string, text: string, placeholder?: string) => (
    <TextField
      key={k}
      id={id}
      data-testid={id}
      label={text}
      placeholder={placeholder}
      value={draft[k]}
      onChange={(e) => set({ [k]: e.target.value })}
    />
  );

  return (
    <>
      <PageHeader
        title="Shifts"
        description="Sorting, the Saturday distribution and the van, in time order."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate(`/ui/${P}/new`)}>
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
            <Button variant="quiet" data-testid={`${P}-clear-filters`} onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        {filterField("status", `${P}-filter-status`, "Status", "open or cancelled")}
        {filterField("startsFrom", `${P}-filter-startsAt-min`, "Starts at from", "2031-05-03T09:00:00Z")}
        {filterField("startsTo", `${P}-filter-startsAt-max`, "Starts at to", "2031-05-10T00:00:00Z")}
        {filterField("spotsFrom", `${P}-filter-spotsLeft-min`, "Spots left from")}
        {filterField("spotsTo", `${P}-filter-spotsLeft-max`, "Spots left to")}
      </FilterBar>
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <PageAlert testId={`${P}-alert`} message={errorMessage(list.error)} />
      ) : list.data.length === 0 ? (
        filtered ? (
          <Empty
            testId={`${P}-empty`}
            title="No shifts match these filters"
            action={
              <Button variant="secondary" onClick={clear}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <Empty testId={`${P}-empty`} title="No shifts yet" description="Coordinators add shifts for volunteers to pick." />
        )
      ) : (
        <DataTable path={P} caption="Shifts" columns={shiftColumns} rows={list.data} />
      )}
    </>
  );
}

type Values = { title: string; startsAt: string; endsAt: string; cap: string };
const FIELDS: { key: keyof Values; hint?: string; placeholder?: string }[] = [
  { key: "title" },
  { key: "startsAt", hint: "With a time zone, like 2031-05-03T09:00:00Z", placeholder: "2031-05-03T09:00:00Z" },
  { key: "endsAt", hint: "After it starts, at most 12 hours later", placeholder: "2031-05-03T12:00:00Z" },
  { key: "cap", hint: "How many people it takes, 1 to 50" },
];

function toNumber(text: string): unknown {
  const t = text.trim();
  if (t === "") return undefined;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
}

function ShiftFormBody({ initial, existing }: { initial: Values; existing?: Shift }) {
  const [values, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: unknown) =>
      existing ? api<Shift>("PATCH", `/${P}/${existing.id}`, body) : api<Shift>("POST", `/${P}`, body),
    onSuccess: async (row) => {
      queryClient.setQueryData(["shifts", "one", row.id], row);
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
    const body = { title: values.title, startsAt: values.startsAt.trim(), endsAt: values.endsAt.trim(), cap: toNumber(values.cap) };
    const parsed = (existing ? shiftUpdateSchema : shiftCreateSchema).safeParse(body);
    const errs = parsed.success ? {} : zodFieldErrors(parsed.error);
    if (parsed.success && existing) {
      const p = shiftTimesProblem(body.startsAt, body.endsAt);
      if (p) errs[p.field] = p.message;
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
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
            type="text"
            inputMode={f.key === "cap" ? "numeric" : undefined}
            hint={f.hint}
            placeholder={f.placeholder}
            value={values[f.key]}
            error={errors[f.key]}
            onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
          />
        ))}
      </Form>
    </>
  );
}

export function ShiftNew() {
  return (
    <>
      <PageHeader title="New shift" description="Only coordinators add shifts. A new shift can't start in the past." />
      <ShiftFormBody initial={{ title: "", startsAt: "", endsAt: "", cap: "" }} />
    </>
  );
}

export function ShiftEdit({ id }: { id: string }) {
  const one = useShift(id);
  return (
    <>
      <PageHeader title="Edit shift" description="Once someone has signed up, the times are fixed and the cap can't drop below them." />
      {one.isPending ? (
        <Loading />
      ) : one.isError ? (
        <PageAlert testId={`${P}-alert`} message={errorMessage(one.error)} />
      ) : (
        <ShiftFormBody
          key={one.data.id}
          existing={one.data}
          initial={{ title: one.data.title, startsAt: one.data.startsAt, endsAt: one.data.endsAt, cap: String(one.data.cap) }}
        />
      )}
    </>
  );
}

export function ShiftDetail({ id }: { id: string }) {
  const one = useShift(id);
  const volunteers = useVolunteers();
  const { userId } = useSession();
  const me = (volunteers.data ?? []).find((v) => v.userName === userId);
  const [alert, setAlert] = useState<string | null>(null);
  const children = useChildSignups("shifts", id, one.isSuccess);

  const cancel = useMutation({
    mutationFn: () => api<Shift>("POST", `/${P}/${id}/cancel`),
    onMutate: () => setAlert(null),
    onSuccess: async (row) => {
      queryClient.setQueryData(["shifts", "one", id], row);
      await invalidateAll();
    },
    onError: (e) => setAlert(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${id}`),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ["shifts", "one", id] });
      await invalidateAll();
      navigate(`/ui/${P}`);
    },
    onError: (e) => setAlert(errorMessage(e)),
  });
  const signMeUp = useMutation({
    mutationFn: () => api<Signup>("POST", `/signups`, { shiftId: id, volunteerId: me?.id }),
    onMutate: () => setAlert(null),
    onSuccess: () => invalidateAll(),
    onError: (e) => setAlert(errorMessage(e)),
  });

  if (one.isPending) return <Loading />;
  if (one.isError) return <PageAlert testId={`${P}-alert`} message={errorMessage(one.error)} />;
  const s = one.data;
  const alreadyOn = (children.data ?? []).some((c) => c.volunteerId === me?.id && c.status === "confirmed");
  return (
    <>
      <PageHeader
        eyebrow="Shift"
        title={s.title}
        actions={
          <>
            {me && s.status === "open" && !alreadyOn ? (
              <Button disabled={signMeUp.isPending} onClick={() => signMeUp.mutate()}>
                Sign me up
              </Button>
            ) : null}
            <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/ui/${P}/${s.id}/edit`)}>
              Edit
            </Button>
            <Button variant="secondary" data-testid={`${P}-action-cancel`} disabled={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel
            </Button>
            <DeleteControl path={P} what="shift" busy={remove.isPending} onConfirm={() => remove.mutateAsync().catch(() => undefined)} />
          </>
        }
      />
      <PageAlert testId={`${P}-alert`} message={alert} />
      <Detail
        testId={`${P}-detail`}
        items={[
          { label: "Id", value: s.id },
          { label: label("title"), value: s.title },
          { label: label("startsAt"), value: s.startsAt },
          { label: label("endsAt"), value: s.endsAt },
          { label: label("cap"), value: show(s.cap) },
          { label: label("filled"), value: show(s.filled) },
          { label: label("spotsLeft"), value: show(s.spotsLeft) },
          { label: label("status"), value: s.status },
        ]}
      />
      <h2 className="app-section-title">Sign-ups</h2>
      <SignupChildTable query={children} hide="shiftId" />
    </>
  );
}
