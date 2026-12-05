import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Card, EmptyState, FilterBar, Form, PageHeader, TextField, type TableColumn } from "panel-frame-ui";
import { fieldErrors } from "../../shared/errors.ts";
import { shiftCreate, shiftTimeProblem, shiftUpdate } from "../../shared/shifts.ts";
import { api, dropFromLists, invalidateAll, keys, queryClient, type Shift, type Signup } from "../api.ts";
import { DeleteButton, Detail, ErrorAlert, Loading, NewButton, numberOrText, RowTable, StatusBadge } from "../common.tsx";
import { navigate, useLocation } from "../router.tsx";
import { shiftDrafts, shiftFilters } from "../stores.ts";
import { ChildSignups } from "./signupsTable.tsx";

const P = "shifts";

const FILTERS = [
  { param: "status", testid: "status", label: "Status" },
  { param: "startsAt.gte", testid: "startsAt-min", label: "Starts at from" },
  { param: "startsAt.lt", testid: "startsAt-max", label: "Starts at to" },
  { param: "spotsLeft.gte", testid: "spotsLeft", label: "Spots left" },
] as const;

export const shiftColumns: TableColumn<Shift>[] = [
  { key: "title", header: "Title" },
  { key: "startsAt", header: "Starts at" },
  { key: "endsAt", header: "Ends at" },
  { key: "cap", header: "Cap", align: "end" },
  { key: "filled", header: "Filled", align: "end" },
  { key: "spotsLeft", header: "Spots left", align: "end" },
  { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
];

export function ShiftList() {
  const { search } = useLocation();
  const applied = new URLSearchParams();
  for (const f of FILTERS) {
    const v = search.get(f.param);
    if (v) applied.set(f.param, v);
  }
  const qs = applied.toString();
  const list = useQuery({ queryKey: [...keys.shifts, "list", qs], queryFn: () => api<Shift[]>("GET", `/shifts${qs ? "?" + qs : ""}`) });
  const draft = shiftFilters((s) => s.draft);
  const { setField, load } = shiftFilters.getState();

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
      <PageHeader title="Shifts" description="Every shift in time order, with the spots still free." actions={<NewButton path={P} />} />
      <FilterBar
        label="Filter shifts"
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
            id={`${P}-filter-${f.testid}`}
            data-testid={`${P}-filter-${f.testid}`}
            label={f.label}
            placeholder={f.param === "status" ? "open or cancelled" : f.param.startsWith("startsAt") ? "2031-05-03T09:00:00Z" : "at least"}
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
              title="No shifts match these filters"
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState title="No shifts yet" description="Add a shift so volunteers can pick it." action={<NewButton path={P} />} />
          )}
        </div>
      ) : (
        <Card>
          <RowTable path={P} caption="Shifts" columns={shiftColumns} rows={list.data} />
        </Card>
      )}
    </>
  );
}

export function ShiftDetail({ id }: { id: string }) {
  const row = useQuery({ queryKey: [...keys.shifts, id], queryFn: () => api<Shift>("GET", `/shifts/${id}`) });
  const signups = useQuery({
    queryKey: [...keys.shifts, id, "signups"],
    queryFn: () => api<Signup[]>("GET", `/shifts/${id}/signups`),
    enabled: row.isSuccess,
  });
  const [error, setError] = useState<unknown>(null);
  const cancel = useMutation({
    mutationFn: () => api<Shift>("POST", `/shifts/${id}/cancel`),
    onMutate: () => setError(null),
    onSuccess: async (saved) => {
      queryClient.setQueryData([...keys.shifts, id], saved);
      await invalidateAll();
    },
    onError: (e) => setError(e),
  });
  if (row.isPending) return <Loading />;
  if (row.isError) return <ErrorAlert testid={`${P}-alert`} error={row.error} />;
  const s = row.data;
  return (
    <>
      <PageHeader
        eyebrow="Shift"
        title={s.title}
        actions={
          <>
            <Button variant="secondary" data-testid={`${P}-edit`} onClick={() => navigate(`/${P}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="secondary" onClick={() => navigate(`/signups/new?shiftId=${id}`)}>
              Sign up
            </Button>
            <Button variant="secondary" data-testid={`${P}-action-cancel`} disabled={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel
            </Button>
            <DeleteButton
              path={P}
              what={s.title}
              onDelete={async () => {
                setError(null);
                try {
                  await api("DELETE", `/shifts/${id}`);
                  dropFromLists(keys.shifts, id);
                  navigate(`/${P}`);
                  queryClient.removeQueries({ queryKey: [...keys.shifts, id] });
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
            { label: "Id", value: s.id },
            { label: "Title", value: s.title },
            { label: "Starts at", value: s.startsAt },
            { label: "Ends at", value: s.endsAt },
            { label: "Cap", value: String(s.cap) },
            { label: "Filled", value: String(s.filled) },
            { label: "Spots left", value: String(s.spotsLeft) },
            { label: "Status", value: s.status },
          ]}
        />
      </Card>
      <h2 className="app-section-title">Sign-ups</h2>
      {signups.isPending ? <Loading rows={2} /> : signups.isError ? null : <ChildSignups rows={signups.data} omit="shiftId" caption="Sign-ups" />}
    </>
  );
}

const FORM_FIELDS = [
  { name: "title", label: "Title", hint: "3 to 80 characters" },
  { name: "startsAt", label: "Starts at", hint: "With a time zone, e.g. 2031-05-03T09:00:00Z" },
  { name: "endsAt", label: "Ends at", hint: "After the start, at most 12 hours later" },
  { name: "cap", label: "Cap", hint: "How many people it takes, 1 to 50" },
] as const;

export function ShiftForm({ id }: { id?: string }) {
  const key = id ?? "new";
  const row = useQuery({ queryKey: [...keys.shifts, id], queryFn: () => api<Shift>("GET", `/shifts/${id}`), enabled: !!id });
  const draft = shiftDrafts((s) => s.drafts[key]);
  const { init, set, clear } = shiftDrafts.getState();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!id) init(key, { title: "", startsAt: "", endsAt: "", cap: "" });
    else if (row.data) {
      const s = row.data;
      init(key, { title: s.title, startsAt: s.startsAt, endsAt: s.endsAt, cap: String(s.cap) });
    }
  }, [id, key, row.data, init]);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api<Shift>("PATCH", `/shifts/${id}`, body) : api<Shift>("POST", "/shifts", body)),
    onSuccess: async (saved) => {
      queryClient.setQueryData([...keys.shifts, saved.id], saved);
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
    const body = {
      title: values.title ?? "",
      startsAt: values.startsAt ?? "",
      endsAt: values.endsAt ?? "",
      cap: numberOrText(values.cap),
    };
    const result = (id ? shiftUpdate.required() : shiftCreate).safeParse(body);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    if (id) {
      const original = row.data!;
      const moved = Date.parse(body.startsAt) !== Date.parse(original.startsAt);
      const problem = shiftTimeProblem(body.startsAt, body.endsAt, moved);
      if (problem) {
        setErrors({ [problem.field]: problem.message });
        return;
      }
    }
    setErrors({});
    save.mutate(result.data);
  }

  return (
    <>
      <PageHeader eyebrow="Shifts" title={id ? "Edit shift" : "New shift"} />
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
          {FORM_FIELDS.map((f) => (
            <TextField
              key={f.name}
              id={`${P}-field-${f.name}`}
              data-testid={`${P}-field-${f.name}`}
              label={f.label}
              type="text"
              inputMode={f.name === "cap" ? "numeric" : undefined}
              hint={f.hint}
              value={values[f.name] ?? ""}
              error={errors[f.name]}
              onChange={(e) => set(key, f.name, e.target.value)}
            />
          ))}
        </Form>
      </Card>
    </>
  );
}
