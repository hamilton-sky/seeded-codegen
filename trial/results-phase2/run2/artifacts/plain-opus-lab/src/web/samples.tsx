import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Badge,
  Button,
  Card,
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
import { useEffect, type FormEvent } from "react";
import { create } from "zustand";
import {
  api,
  checkTime,
  DataTable,
  errorText,
  KINDS,
  label,
  Link,
  navigate,
  PAGE_SIZE,
  show,
  STATUSES,
  useLocation,
  zonedOrEmpty,
  type Handling,
  type Page,
  type Sample,
} from "./lib";

/* ---------------- list ---------------- */

type Filters = { q: string; kind: string; status: string; from: string; to: string; archived: boolean };
const NO_FILTERS: Filters = { q: "", kind: "", status: "", from: "", to: "", archived: false };

const useFilterDraft = create<{
  draft: Filters;
  set: (patch: Partial<Filters>) => void;
  reset: (filters: Filters) => void;
}>((setState) => ({
  draft: NO_FILTERS,
  set: (patch) => setState((s) => ({ draft: { ...s.draft, ...patch } })),
  reset: (filters) => setState({ draft: filters }),
}));

function readFilters(search: URLSearchParams): Filters {
  return {
    q: search.get("q") ?? "",
    kind: search.get("kind") ?? "",
    status: search.get("status") ?? "",
    from: search.get("from") ?? "",
    to: search.get("to") ?? "",
    archived: search.get("archived") === "include",
  };
}

function listUrl(filters: Filters, page = 1): string {
  const p = new URLSearchParams();
  if (filters.q.trim()) p.set("q", filters.q.trim());
  if (filters.kind.trim()) p.set("kind", filters.kind.trim());
  if (filters.status.trim()) p.set("status", filters.status.trim());
  if (filters.from.trim()) p.set("from", filters.from.trim());
  if (filters.to.trim()) p.set("to", filters.to.trim());
  if (filters.archived) p.set("archived", "include");
  if (page > 1) p.set("page", String(page));
  const text = p.toString();
  return `/ui/samples${text ? `?${text}` : ""}`;
}

const columns = [
  {
    key: "number",
    header: label("number"),
    cell: (s: Sample) => (
      <Link to={`/ui/samples/${s.id}`} className="app-mono">
        {s.number}
      </Link>
    ),
  },
  { key: "kind", header: label("kind") },
  { key: "collectedAt", header: label("collectedAt") },
  { key: "location", header: label("location") },
  { key: "temperature", header: label("temperature"), cell: (s: Sample) => show(s.temperature) },
  { key: "status", header: label("status") },
  { key: "archivedAt", header: label("archivedAt") },
  { key: "handlingCount", header: label("handlingCount"), cell: (s: Sample) => show(s.handlingCount) },
];

export function SamplesList() {
  const { search } = useLocation();
  const key = search.toString();
  const applied = readFilters(search);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const { draft, set, reset } = useFilterDraft();

  useEffect(() => {
    reset(readFilters(new URLSearchParams(key)));
  }, [key, reset]);

  const params = new URLSearchParams();
  if (applied.q) params.set("q", applied.q);
  if (applied.kind) params.set("kind", applied.kind);
  if (applied.status) params.set("status", applied.status);
  if (applied.from) params.set("collectedAt.gte", applied.from);
  if (applied.to) params.set("collectedAt.lt", applied.to);
  if (applied.archived) params.set("archived", "include");
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));

  const query = useQuery({
    queryKey: ["samples", "list", params.toString()],
    queryFn: () => api<Page<Sample>>(`/samples?${params.toString()}`),
  });
  const filtered = Object.entries(applied).some(([, v]) => Boolean(v));
  const rangeError =
    (!zonedOrEmpty(draft.from) || !zonedOrEmpty(draft.to)) ? "Use a date-time with a time zone" : undefined;

  function apply(event: FormEvent) {
    event.preventDefault();
    navigate(listUrl(draft));
  }

  function clear() {
    reset(NO_FILTERS);
    navigate("/ui/samples");
  }

  const pageCount = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="app-stack">
      <PageHeader
        title="Samples"
        description="The sample register: every sample the lab has received."
        actions={
          <Button data-testid="samples-new" onClick={() => navigate("/ui/samples/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter samples"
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
          placeholder="2026-11-01T00:00:00Z"
          value={draft.from}
          error={zonedOrEmpty(draft.from) ? undefined : rangeError}
          onChange={(e) => set({ from: e.target.value })}
        />
        <TextField
          id="samples-filter-collectedAt-max"
          data-testid="samples-filter-collectedAt-max"
          label={`${label("collectedAt")} to`}
          placeholder="2026-12-01T00:00:00Z"
          value={draft.to}
          error={zonedOrEmpty(draft.to) ? undefined : rangeError}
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
        <div aria-busy="true" className="app-stack">
          <Skeleton style={{ height: 28 }} />
          <Skeleton style={{ height: 28 }} />
          <Skeleton style={{ height: 28 }} />
        </div>
      ) : query.isError ? (
        <Alert tone="error" data-testid="samples-alert">
          {errorText(query.error)}
        </Alert>
      ) : query.data.items.length === 0 ? (
        <div data-testid="samples-empty">
          {filtered ? (
            <EmptyState
              title="No samples match these filters"
              description="Change the filters or clear them to see the whole register."
              action={
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No samples yet"
              description="Register the first sample when it comes in."
              action={<Button onClick={() => navigate("/ui/samples/new")}>New sample</Button>}
            />
          )}
        </div>
      ) : (
        <>
          <DataTable testid="samples" caption="Samples" columns={columns} rows={query.data.items} />
          <div data-testid="samples-pagination">
            <Pagination
              page={page}
              pageCount={pageCount}
              onPageChange={(next) => navigate(listUrl(applied, next))}
            />
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- form ---------------- */

type Draft = { kind: string; collectedAt: string; location: string; temperature: string; notes: string };
type Errors = Partial<Record<keyof Draft, string>>;
const EMPTY: Draft = { kind: "", collectedAt: "", location: "", temperature: "", notes: "" };

const useSampleDraft = create<{
  values: Draft;
  errors: Errors;
  formError: string;
  loadedFor: string | null;
  set: (patch: Partial<Draft>) => void;
  load: (values: Draft, loadedFor: string | null) => void;
  fail: (errors: Errors, formError?: string) => void;
}>((setState) => ({
  values: EMPTY,
  errors: {},
  formError: "",
  loadedFor: null,
  set: (patch) => setState((s) => ({ values: { ...s.values, ...patch } })),
  load: (values, loadedFor) => setState({ values, loadedFor, errors: {}, formError: "" }),
  fail: (errors, formError = "") => setState({ errors, formError }),
}));

function validate(v: Draft): Errors {
  const errors: Errors = {};
  if (!KINDS.includes(v.kind)) errors.kind = "Choose a kind";
  const time = checkTime(v.collectedAt);
  if (time) errors.collectedAt = time;
  const loc = v.location.trim();
  if (!loc) errors.location = "Required";
  else if (v.location.length > 60) errors.location = "At most 60 characters";
  const t = v.temperature.trim();
  if (!t) errors.temperature = "Required";
  else if (!/^[-+]?\d+(\.\d+)?$/.test(t)) errors.temperature = "Must be a number";
  else if (Number(t) >= 8) errors.temperature = "Must be below 8 °C";
  else if (Number(t) < -90) errors.temperature = "Must be -90 °C or warmer";
  if (v.notes.length > 4000) errors.notes = "At most 4000 characters";
  return errors;
}

function toDraft(s: Sample): Draft {
  return {
    kind: s.kind,
    collectedAt: s.collectedAt,
    location: s.location,
    temperature: String(s.temperature),
    notes: s.notes ?? "",
  };
}

export function SampleForm({ id }: { id?: string }) {
  const client = useQueryClient();
  const { values, errors, formError, loadedFor, set, load, fail } = useSampleDraft();
  const existing = useQuery({
    queryKey: ["samples", "one", id],
    queryFn: () => api<Sample>(`/samples/${id}`),
    enabled: Boolean(id),
  });
  const marker = id ?? "new";

  useEffect(() => {
    if (!id) load(EMPTY, "new");
  }, [id, load]);
  useEffect(() => {
    if (id && existing.data && loadedFor !== id) load(toDraft(existing.data), id);
  }, [id, existing.data, loadedFor, load]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id
        ? api<Sample>(`/samples/${id}`, { method: "PATCH", body })
        : api<Sample>("/samples", { method: "POST", body }),
    onSuccess: (row) => {
      client.setQueryData(["samples", "one", row.id], row);
      void client.invalidateQueries({ queryKey: ["samples", "list"] });
      void client.invalidateQueries({ queryKey: ["samples", "all"] });
      load(EMPTY, null);
      navigate(`/ui/samples/${row.id}`);
    },
    onError: (error) => fail({}, errorText(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate(values);
    if (Object.keys(found).length > 0) {
      fail(found);
      return;
    }
    fail({});
    save.mutate({
      kind: values.kind,
      collectedAt: values.collectedAt.trim(),
      location: values.location,
      temperature: Number(values.temperature.trim()),
      notes: values.notes === "" ? null : values.notes,
    });
  }

  if (id && existing.isPending) {
    return (
      <div aria-busy="true">
        <Skeleton style={{ height: 160 }} />
      </div>
    );
  }
  if (id && existing.isError) {
    return (
      <Alert tone="error" data-testid="samples-alert">
        {errorText(existing.error)}
      </Alert>
    );
  }
  const ready = loadedFor === marker;

  return (
    <div className="app-stack">
      <PageHeader
        title={id ? `Edit ${existing.data?.number ?? "sample"}` : "New sample"}
        description={id ? "Change what is recorded about this sample." : "Register a sample as it comes in. The number is given by the register."}
      />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={save.isPending}
          error={formError ? <span data-testid="samples-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="samples-submit" disabled={save.isPending || !ready}>
                {id ? "Save" : "Create"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate(id ? `/ui/samples/${id}` : "/ui/samples")}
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
            onChange={(e) => set({ kind: e.target.value })}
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
            onChange={(e) => set({ collectedAt: e.target.value })}
          />
          <TextField
            id="samples-field-location"
            data-testid="samples-field-location"
            label={label("location")}
            value={values.location}
            error={errors.location}
            onChange={(e) => set({ location: e.target.value })}
          />
          <TextField
            id="samples-field-temperature"
            data-testid="samples-field-temperature"
            type="text"
            inputMode="decimal"
            label={label("temperature")}
            hint="Degrees Celsius, from -90 to below 8"
            value={values.temperature}
            error={errors.temperature}
            onChange={(e) => set({ temperature: e.target.value })}
          />
          <TextArea
            id="samples-field-notes"
            data-testid="samples-field-notes"
            label={label("notes")}
            rows={4}
            value={values.notes}
            error={errors.notes}
            onChange={(e) => set({ notes: e.target.value })}
          />
        </Form>
      </Card>
    </div>
  );
}

/* ---------------- detail ---------------- */

const ACTIONS: { action: string; label: string }[] = [
  { action: "start", label: "Start" },
  { action: "report", label: "Report" },
  { action: "dispose", label: "Dispose" },
  { action: "archive", label: "Archive" },
  { action: "restore", label: "Restore" },
];

const STATUS_TONE: Record<string, "neutral" | "accent" | "success" | "danger"> = {
  received: "neutral",
  "in-analysis": "accent",
  reported: "success",
  disposed: "danger",
};

const logColumns = [
  {
    key: "handledBy",
    header: label("handledBy"),
    cell: (h: Handling) => <Link to={`/ui/handlings/${h.id}`}>{h.handledBy}</Link>,
  },
  { key: "handledAt", header: label("handledAt") },
  { key: "step", header: label("step") },
  { key: "note", header: label("note") },
];

export function SampleDetail({ id }: { id: string }) {
  const client = useQueryClient();
  const sample = useQuery({ queryKey: ["samples", "one", id], queryFn: () => api<Sample>(`/samples/${id}`) });
  const log = useQuery({
    queryKey: ["samples", "log", id],
    queryFn: () => api<Page<Handling>>(`/samples/${id}/handlings`),
    enabled: sample.isSuccess,
  });
  const move = useMutation({
    mutationFn: (action: string) => api<Sample>(`/samples/${id}/${action}`, { method: "POST" }),
    onSuccess: (row) => {
      client.setQueryData(["samples", "one", id], row);
      void client.invalidateQueries({ queryKey: ["samples", "list"] });
      void client.invalidateQueries({ queryKey: ["samples", "all"] });
    },
  });

  useEffect(() => {
    move.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (sample.isPending) {
    return (
      <div aria-busy="true" className="app-stack">
        <Skeleton style={{ height: 32 }} />
        <Skeleton style={{ height: 200 }} />
      </div>
    );
  }
  if (sample.isError) {
    return (
      <div className="app-stack">
        <PageHeader title="Sample" />
        <Alert tone="error" data-testid="samples-alert">
          {errorText(sample.error)}
        </Alert>
        <div>
          <Link to="/ui/samples">Back to the register</Link>
        </div>
      </div>
    );
  }
  const s = sample.data;
  const archived = s.archivedAt !== null;

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/ui/samples">Samples</Link>}
        title={<span className="app-mono">{s.number}</span>}
        description={
          <span className="app-row">
            <Badge tone={STATUS_TONE[s.status] ?? "neutral"}>{s.status}</Badge>
            {archived ? <Badge tone="warning">archived</Badge> : null}
          </span>
        }
        actions={
          <Button data-testid="samples-edit" variant="secondary" onClick={() => navigate(`/ui/samples/${id}/edit`)}>
            Edit
          </Button>
        }
      />
      {move.isError ? (
        <Alert tone="error" data-testid="samples-alert">
          {errorText(move.error)}
        </Alert>
      ) : null}
      <Card>
        <DescriptionList
          data-testid="samples-detail"
          items={[
            { label: "Id", value: s.id },
            { label: label("number"), value: s.number },
            { label: label("kind"), value: s.kind },
            { label: label("collectedAt"), value: s.collectedAt },
            { label: label("location"), value: s.location },
            { label: label("temperature"), value: show(s.temperature) },
            { label: label("notes"), value: show(s.notes) },
            { label: label("status"), value: s.status },
            { label: label("archivedAt"), value: show(s.archivedAt) },
            { label: label("handlingCount"), value: show(s.handlingCount) },
          ]}
        />
      </Card>
      <div className="app-row">
        {ACTIONS.map(({ action, label: text }) => (
          <Button
            key={action}
            data-testid={`samples-action-${action}`}
            variant={action === "dispose" ? "danger" : "secondary"}
            disabled={move.isPending}
            onClick={() => move.mutate(action)}
          >
            {text}
          </Button>
        ))}
      </div>
      <div className="app-row" style={{ justifyContent: "space-between" }}>
        <h2 className="app-section-title">Handling log</h2>
        <Button variant="secondary" onClick={() => navigate(`/ui/handlings/new?sampleId=${encodeURIComponent(id)}`)}>
          Log handling
        </Button>
      </div>
      {log.isPending ? (
        <div aria-busy="true">
          <Skeleton style={{ height: 60 }} />
        </div>
      ) : log.isError ? (
        <Alert tone="error">{errorText(log.error)}</Alert>
      ) : log.data.items.length === 0 ? (
        <p style={{ color: "var(--pf-muted)" }}>Nobody has handled this sample yet.</p>
      ) : (
        <DataTable testid="handlings" caption="Handling log" columns={logColumns} rows={log.data.items} />
      )}
    </div>
  );
}
