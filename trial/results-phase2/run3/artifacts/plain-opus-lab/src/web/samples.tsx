import { useEffect, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import {
  Alert,
  Button,
  Checkbox,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  Pagination,
  SelectField,
  Skeleton,
  TextArea,
  TextField,
} from "panel-frame-ui";
import {
  api,
  DataTable,
  errorText,
  KINDS,
  label,
  Link,
  navigate,
  PAGE_SIZE,
  show,
  useLocation,
  ZONED_TIME,
  type Column,
  type Handling,
  type Page,
  type Sample,
} from "./lib";

export function Loading() {
  return (
    <div aria-busy="true" className="app-stack">
      <Skeleton style={{ height: "1.5rem" }} />
      <Skeleton style={{ height: "1.5rem" }} />
      <Skeleton style={{ height: "1.5rem" }} />
    </div>
  );
}

function rangeValue(raw: string): string {
  const v = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : v;
}

/* ---------------- list ---------------- */

type ListDraft = { q: string; kind: string; status: string; from: string; to: string; archived: boolean };
const emptyDraft: ListDraft = { q: "", kind: "", status: "", from: "", to: "", archived: false };

const useListDraft = create<{ draft: ListDraft; set: (patch: Partial<ListDraft>) => void; reset: (d: ListDraft) => void }>(
  (setState) => ({
    draft: emptyDraft,
    set: (patch) => setState((s) => ({ draft: { ...s.draft, ...patch } })),
    reset: (d) => setState({ draft: d }),
  }),
);

function draftFromUrl(search: URLSearchParams): ListDraft {
  return {
    q: search.get("q") ?? "",
    kind: search.get("kind") ?? "",
    status: search.get("status") ?? "",
    from: search.get("collectedAt.gte") ?? "",
    to: search.get("collectedAt.lt") ?? "",
    archived: search.get("archived") === "include",
  };
}

export function SampleList() {
  const { search } = useLocation();
  const searchKey = search.toString();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied = draftFromUrl(search);
  const { draft, set, reset } = useListDraft();

  useEffect(() => {
    reset(draftFromUrl(new URLSearchParams(searchKey)));
  }, [searchKey, reset]);

  const params = new URLSearchParams();
  if (applied.q) params.set("q", applied.q);
  if (applied.kind) params.set("kind", applied.kind);
  if (applied.status) params.set("status", applied.status);
  if (applied.from) params.set("collectedAt.gte", rangeValue(applied.from));
  if (applied.to) params.set("collectedAt.lt", rangeValue(applied.to));
  if (applied.archived) params.set("archived", "include");
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const query = useQuery({
    queryKey: ["samples", "list", params.toString()],
    queryFn: () => api<Page<Sample>>("GET", `/samples?${params.toString()}`),
  });

  const filtered = Boolean(applied.q || applied.kind || applied.status || applied.from || applied.to);

  function apply(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (draft.q.trim()) next.set("q", draft.q.trim());
    if (draft.kind.trim()) next.set("kind", draft.kind.trim());
    if (draft.status.trim()) next.set("status", draft.status.trim());
    if (draft.from.trim()) next.set("collectedAt.gte", draft.from.trim());
    if (draft.to.trim()) next.set("collectedAt.lt", draft.to.trim());
    if (draft.archived) next.set("archived", "include");
    const qs = next.toString();
    navigate(`/ui/samples${qs ? `?${qs}` : ""}`);
  }

  function clear() {
    reset(emptyDraft);
    navigate("/ui/samples");
  }

  function goTo(n: number) {
    const next = new URLSearchParams(search);
    next.set("page", String(n));
    navigate(`/ui/samples?${next.toString()}`);
  }

  const columns: Column<Sample>[] = [
    { key: "number", header: label("number"), cell: (s) => <Link to={`/ui/samples/${s.id}`}>{s.number}</Link> },
    { key: "kind", header: label("kind") },
    { key: "collectedAt", header: label("collectedAt") },
    { key: "location", header: label("location") },
    { key: "temperature", header: label("temperature") },
    { key: "status", header: label("status") },
    { key: "archivedAt", header: label("archivedAt") },
    { key: "handlingCount", header: label("handlingCount") },
  ];

  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="app-stack">
      <PageHeader
        title="Samples"
        description="The sample register, most recently collected first."
        actions={
          <Button data-testid="samples-new" onClick={() => navigate("/ui/samples/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter samples"
        role="search"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="secondary" data-testid="samples-clear-filters" onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        <TextField
          id="samples-search"
          data-testid="samples-search"
          type="search"
          label="Search"
          value={draft.q}
          onChange={(e) => set({ q: e.target.value })}
        />
        <TextField
          id="samples-filter-kind"
          data-testid="samples-filter-kind"
          label={label("kind")}
          value={draft.kind}
          onChange={(e) => set({ kind: e.target.value })}
        />
        <TextField
          id="samples-filter-status"
          data-testid="samples-filter-status"
          label={label("status")}
          value={draft.status}
          onChange={(e) => set({ status: e.target.value })}
        />
        <TextField
          id="samples-filter-collectedAt-min"
          data-testid="samples-filter-collectedAt-min"
          label={`${label("collectedAt")} from`}
          placeholder="2026-01-01T00:00:00Z"
          value={draft.from}
          onChange={(e) => set({ from: e.target.value })}
        />
        <TextField
          id="samples-filter-collectedAt-max"
          data-testid="samples-filter-collectedAt-max"
          label={`${label("collectedAt")} to`}
          placeholder="2026-12-31T00:00:00Z"
          value={draft.to}
          onChange={(e) => set({ to: e.target.value })}
        />
        <Checkbox
          id="samples-filter-archived"
          label="Include archived"
          checked={draft.archived}
          onChange={(e) => set({ archived: e.target.checked })}
        />
      </FilterBar>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Alert tone="error" data-testid="samples-alert">
          {errorText(query.error)}
        </Alert>
      ) : query.data.items.length === 0 ? (
        <div data-testid="samples-empty">
          <EmptyState
            title={filtered ? "No samples match these filters" : "No samples yet"}
            description={filtered ? "Change or clear the filters to see more." : "Register the first sample."}
            action={
              filtered ? (
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <DataTable path="samples" caption="Samples" columns={columns} rows={query.data.items} />
          <div data-testid="samples-pagination">
            <Pagination page={page} pageCount={pageCount} onPageChange={goTo} />
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- detail ---------------- */

const ACTIONS = [
  { action: "start", text: "Start" },
  { action: "report", text: "Report" },
  { action: "dispose", text: "Dispose" },
  { action: "archive", text: "Archive" },
  { action: "restore", text: "Restore" },
];

export function SampleDetail({ id }: { id: string }) {
  const client = useQueryClient();
  const sample = useQuery({ queryKey: ["samples", id], queryFn: () => api<Sample>("GET", `/samples/${encodeURIComponent(id)}`) });
  const log = useQuery({
    queryKey: ["samples", id, "handlings"],
    queryFn: () => api<Page<Handling>>("GET", `/samples/${encodeURIComponent(id)}/handlings`),
    enabled: sample.isSuccess,
  });
  const move = useMutation({
    mutationFn: (action: string) => api<Sample>("POST", `/samples/${encodeURIComponent(id)}/${action}`),
    onSuccess: (data) => {
      client.setQueryData(["samples", id], data);
      void client.invalidateQueries({ queryKey: ["samples", "list"] });
    },
  });

  if (sample.isPending) return <Loading />;
  if (sample.isError)
    return (
      <div className="app-stack">
        <PageHeader title="Sample" />
        <Alert tone="error" data-testid="samples-alert">
          {errorText(sample.error)}
        </Alert>
      </div>
    );
  const s = sample.data;
  const fields: (keyof Sample)[] = [
    "number",
    "kind",
    "collectedAt",
    "location",
    "temperature",
    "notes",
    "status",
    "archivedAt",
    "handlingCount",
  ];
  const logColumns: Column<Handling>[] = [
    { key: "handledBy", header: label("handledBy"), cell: (h) => <Link to={`/ui/handlings/${h.id}`}>{h.handledBy}</Link> },
    { key: "handledAt", header: label("handledAt") },
    { key: "step", header: label("step") },
    { key: "note", header: label("note") },
  ];

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="Sample"
        title={s.number}
        actions={
          <Button data-testid="samples-edit" variant="secondary" onClick={() => navigate(`/ui/samples/${s.id}/edit`)}>
            Edit
          </Button>
        }
      />
      {move.isError ? (
        <Alert tone="error" data-testid="samples-alert">
          {errorText(move.error)}
        </Alert>
      ) : null}
      <div className="app-row">
        {ACTIONS.map((a) => (
          <Button
            key={a.action}
            variant="secondary"
            data-testid={`samples-action-${a.action}`}
            disabled={move.isPending}
            onClick={() => move.mutate(a.action)}
          >
            {a.text}
          </Button>
        ))}
      </div>
      <DescriptionList
        data-testid="samples-detail"
        items={[
          { label: "Id", value: s.id },
          ...fields.map((f) => ({
            label: label(f),
            value: f === "notes" ? <span className="app-pre">{show(s[f])}</span> : show(s[f]),
          })),
        ]}
      />
      <div className="app-row">
        <h2 className="app-section-title">Handling log</h2>
        <Button variant="secondary" onClick={() => navigate(`/ui/handlings/new?sampleId=${encodeURIComponent(s.id)}`)}>
          Log handling
        </Button>
      </div>
      {log.isPending ? (
        <Loading />
      ) : log.isError ? (
        <Alert tone="error" data-testid="handlings-alert">
          {errorText(log.error)}
        </Alert>
      ) : log.data.items.length === 0 ? (
        <p className="pf-empty-description">Nothing logged yet.</p>
      ) : (
        <DataTable path="handlings" caption="Handling log" columns={logColumns} rows={log.data.items} />
      )}
    </div>
  );
}

/* ---------------- form ---------------- */

type SampleDraft = { kind: string; collectedAt: string; location: string; temperature: string; notes: string };
const blankSample: SampleDraft = { kind: "", collectedAt: "", location: "", temperature: "", notes: "" };

const useSampleDraft = create<{
  key: string | null;
  values: SampleDraft;
  errors: Partial<Record<keyof SampleDraft, string>>;
  start: (key: string, values: SampleDraft) => void;
  set: (field: keyof SampleDraft, value: string) => void;
  setErrors: (errors: Partial<Record<keyof SampleDraft, string>>) => void;
}>((setState) => ({
  key: null,
  values: blankSample,
  errors: {},
  start: (key, values) => setState({ key, values, errors: {} }),
  set: (field, value) => setState((s) => ({ values: { ...s.values, [field]: value } })),
  setErrors: (errors) => setState({ errors }),
}));

function checkSample(v: SampleDraft): Partial<Record<keyof SampleDraft, string>> {
  const errors: Partial<Record<keyof SampleDraft, string>> = {};
  if (!KINDS.includes(v.kind)) errors.kind = "Choose a kind";
  if (!v.collectedAt.trim()) errors.collectedAt = "Collected at is required";
  else if (!ZONED_TIME.test(v.collectedAt.trim()))
    errors.collectedAt = "Use a date-time with a time zone, like 2026-11-30T14:05:00Z";
  else if (Date.parse(v.collectedAt.trim()) > Date.now()) errors.collectedAt = "Collected at must not be in the future";
  const loc = v.location.trim();
  if (loc.length < 1 || loc.length > 60) errors.location = "Location must be 1 to 60 characters";
  const t = v.temperature.trim();
  if (!t) errors.temperature = "Temperature is required";
  else if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(t)) errors.temperature = "Temperature must be a number";
  else {
    const n = Number(t);
    if (n >= 8) errors.temperature = "Temperature must be below 8";
    else if (n < -90) errors.temperature = "Temperature must not be below -90";
  }
  if (v.notes.length > 4000) errors.notes = "Notes must be at most 4000 characters";
  return errors;
}

export function SampleForm({ id }: { id?: string }) {
  const client = useQueryClient();
  const editing = id !== undefined;
  const formKey = id ?? "new";
  const existing = useQuery({
    queryKey: ["samples", id],
    queryFn: () => api<Sample>("GET", `/samples/${encodeURIComponent(id ?? "")}`),
    enabled: editing,
  });
  const { key, values, errors, start, set, setErrors } = useSampleDraft();

  useEffect(() => {
    if (!editing) {
      if (key !== "new") start("new", blankSample);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const loaded = existing.data;
  useEffect(() => {
    if (editing && loaded) {
      start(formKey, {
        kind: loaded.kind,
        collectedAt: loaded.collectedAt,
        location: loaded.location,
        temperature: String(loaded.temperature),
        notes: loaded.notes ?? "",
      });
    }
  }, [editing, formKey, loaded, start]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api<Sample>("PATCH", `/samples/${encodeURIComponent(id ?? "")}`, body)
        : api<Sample>("POST", "/samples", body),
    onSuccess: (data) => {
      client.setQueryData(["samples", data.id], data);
      void client.invalidateQueries({ queryKey: ["samples", "list"] });
      start(editing ? formKey : "new", blankSample);
      navigate(`/ui/samples/${data.id}`);
    },
  });

  if (editing && existing.isPending) return <Loading />;
  if (editing && existing.isError)
    return (
      <Alert tone="error" data-testid="samples-alert">
        {errorText(existing.error)}
      </Alert>
    );
  if (key !== formKey) return <Loading />;

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = checkSample(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate({
      kind: values.kind,
      collectedAt: values.collectedAt.trim(),
      location: values.location.trim(),
      temperature: Number(values.temperature.trim()),
      notes: values.notes.trim() ? values.notes : null,
    });
  }

  return (
    <div className="app-stack">
      <PageHeader eyebrow="Samples" title={editing ? `Edit ${loaded?.number ?? ""}` : "New sample"} />
      <Form
        noValidate
        onSubmit={submit}
        busy={save.isPending}
        error={save.isError ? <span data-testid="samples-form-error">{errorText(save.error)}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid="samples-submit" disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
            <Button
              type="button"
              variant="quiet"
              onClick={() => navigate(editing ? `/ui/samples/${id}` : "/ui/samples")}
            >
              Cancel
            </Button>
          </>
        }
      >
        <SelectField
          id="samples-field-kind"
          data-testid="samples-field-kind"
          label={label("kind")}
          value={values.kind}
          error={errors.kind}
          onChange={(e) => set("kind", e.target.value)}
        >
          <option value=""></option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </SelectField>
        <TextField
          id="samples-field-collectedAt"
          data-testid="samples-field-collectedAt"
          label={label("collectedAt")}
          hint="Date and time with its zone, e.g. 2026-11-30T14:05:00Z"
          value={values.collectedAt}
          error={errors.collectedAt}
          onChange={(e) => set("collectedAt", e.target.value)}
        />
        <TextField
          id="samples-field-location"
          data-testid="samples-field-location"
          label={label("location")}
          value={values.location}
          error={errors.location}
          onChange={(e) => set("location", e.target.value)}
        />
        <TextField
          id="samples-field-temperature"
          data-testid="samples-field-temperature"
          label={label("temperature")}
          inputMode="decimal"
          value={values.temperature}
          error={errors.temperature}
          onChange={(e) => set("temperature", e.target.value)}
        />
        <TextArea
          id="samples-field-notes"
          data-testid="samples-field-notes"
          label={label("notes")}
          value={values.notes}
          error={errors.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </Form>
    </div>
  );
}
