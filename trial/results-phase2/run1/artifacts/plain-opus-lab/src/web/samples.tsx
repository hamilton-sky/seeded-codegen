import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
  TextArea,
  TextField,
  type TableColumn,
} from "panel-frame-ui";
import { useEffect, useState, type FormEvent } from "react";
import { create } from "zustand";
import {
  api,
  errorMessage,
  isZonedDateTime,
  KINDS,
  toZoned,
  type Handling,
  type Page,
  type Sample,
} from "./api";
import { Link, navigate, useLocation } from "./router";
import { DataTable, ErrorAlert, fieldLabel, Loading, show } from "./ui";

const PAGE_SIZE = 25;
const P = "samples";

function statusTone(status: string): "neutral" | "success" | "warning" | "danger" | "accent" {
  if (status === "in-analysis") return "warning";
  if (status === "reported") return "success";
  if (status === "disposed") return "danger";
  return "accent";
}

// ---------------------------------------------------------------- list

type FilterDraft = {
  q: string;
  kind: string;
  status: string;
  from: string;
  to: string;
  archived: boolean;
};

const emptyFilters: FilterDraft = { q: "", kind: "", status: "", from: "", to: "", archived: false };

const useSampleFilters = create<{
  draft: FilterDraft;
  set: (patch: Partial<FilterDraft>) => void;
  load: (draft: FilterDraft) => void;
}>((set) => ({
  draft: emptyFilters,
  set: (patch) => set((state) => ({ draft: { ...state.draft, ...patch } })),
  load: (draft) => set({ draft }),
}));

function filtersFromUrl(search: URLSearchParams): FilterDraft {
  return {
    q: search.get("q") ?? "",
    kind: search.get("kind") ?? "",
    status: search.get("status") ?? "",
    from: search.get("collectedAt.gte") ?? "",
    to: search.get("collectedAt.lt") ?? "",
    archived: search.get("archived") === "include",
  };
}

function filtersToParams(draft: FilterDraft): URLSearchParams {
  const params = new URLSearchParams();
  if (draft.q.trim()) params.set("q", draft.q.trim());
  if (draft.kind.trim()) params.set("kind", draft.kind.trim());
  if (draft.status.trim()) params.set("status", draft.status.trim());
  if (draft.from.trim()) params.set("collectedAt.gte", toZoned(draft.from));
  if (draft.to.trim()) params.set("collectedAt.lt", toZoned(draft.to));
  if (draft.archived) params.set("archived", "include");
  return params;
}

const columns: TableColumn<Sample>[] = [
  {
    key: "number",
    header: fieldLabel("number"),
    cell: (s) => (
      <Link to={`/samples/${s.id}`} className="app-mono">
        {s.number}
      </Link>
    ),
  },
  { key: "kind", header: fieldLabel("kind") },
  { key: "collectedAt", header: fieldLabel("collectedAt") },
  { key: "location", header: fieldLabel("location") },
  { key: "temperature", header: fieldLabel("temperature"), align: "end" },
  {
    key: "status",
    header: fieldLabel("status"),
    cell: (s) => <Badge tone={statusTone(s.status)}>{s.status}</Badge>,
  },
  { key: "archivedAt", header: fieldLabel("archivedAt") },
  { key: "handlingCount", header: fieldLabel("handlingCount"), align: "end" },
];

export function SamplesList() {
  const { search } = useLocation();
  const searchKey = search.toString();
  const { draft, set, load } = useSampleFilters();
  useEffect(() => {
    load(filtersFromUrl(new URLSearchParams(searchKey)));
  }, [searchKey, load]);

  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied = filtersToParams(filtersFromUrl(search));
  const filtered = applied.toString() !== "";
  const apiParams = new URLSearchParams(applied);
  apiParams.set("limit", String(PAGE_SIZE));
  apiParams.set("offset", String((page - 1) * PAGE_SIZE));

  const query = useQuery({
    queryKey: ["samples", "list", apiParams.toString()],
    queryFn: () => api<Page<Sample>>("GET", `/samples?${apiParams.toString()}`),
  });

  function apply(event: FormEvent) {
    event.preventDefault();
    const params = filtersToParams(draft);
    const qs = params.toString();
    navigate(qs ? `/samples?${qs}` : "/samples");
  }

  function clear() {
    load(emptyFilters);
    navigate("/samples");
  }

  function goTo(next: number) {
    const params = new URLSearchParams(applied);
    if (next > 1) params.set("page", String(next));
    const qs = params.toString();
    navigate(qs ? `/samples?${qs}` : "/samples");
  }

  const pageCount = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="app-stack">
      <PageHeader
        title="Samples"
        description="The sample register, most recently collected first."
        actions={
          <Button data-testid="samples-new" onClick={() => navigate("/samples/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        role="search"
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
          type="search"
          label="Search"
          id="samples-search"
          data-testid="samples-search"
          value={draft.q}
          onChange={(e) => set({ q: e.target.value })}
        />
        <TextField
          label={fieldLabel("kind")}
          id="samples-filter-kind"
          data-testid="samples-filter-kind"
          value={draft.kind}
          onChange={(e) => set({ kind: e.target.value })}
        />
        <TextField
          label={fieldLabel("status")}
          id="samples-filter-status"
          data-testid="samples-filter-status"
          value={draft.status}
          onChange={(e) => set({ status: e.target.value })}
        />
        <TextField
          label={`${fieldLabel("collectedAt")} from`}
          id="samples-filter-collectedAt-min"
          data-testid="samples-filter-collectedAt-min"
          placeholder="2026-11-01T00:00:00Z"
          value={draft.from}
          onChange={(e) => set({ from: e.target.value })}
        />
        <TextField
          label={`${fieldLabel("collectedAt")} to`}
          id="samples-filter-collectedAt-max"
          data-testid="samples-filter-collectedAt-max"
          placeholder="2026-12-01T00:00:00Z"
          value={draft.to}
          onChange={(e) => set({ to: e.target.value })}
        />
        <Checkbox
          label="Include archived"
          id="samples-filter-archived"
          data-testid="samples-filter-archived"
          checked={draft.archived}
          onChange={(e) => set({ archived: e.target.checked })}
        />
      </FilterBar>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorAlert path={P} message={errorMessage(query.error)} />
      ) : query.data.items.length === 0 ? (
        <div data-testid="samples-empty">
          <EmptyState
            title={filtered ? "No samples match these filters" : "No samples yet"}
            description={
              filtered ? "Clear the filters to see the whole register." : "Register the first sample."
            }
            action={
              filtered ? (
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              ) : (
                <Button onClick={() => navigate("/samples/new")}>New sample</Button>
              )
            }
          />
        </div>
      ) : (
        <>
          <DataTable path={P} columns={columns} rows={query.data.items} caption="Samples" />
          <div data-testid="samples-pagination">
            <Pagination page={page} pageCount={pageCount} onPageChange={goTo} label="Samples pages" />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- form

type SampleValues = {
  kind: string;
  collectedAt: string;
  location: string;
  temperature: string;
  notes: string;
};

const blankSample: SampleValues = { kind: "", collectedAt: "", location: "", temperature: "", notes: "" };

const useSampleDraft = create<{
  values: SampleValues;
  key: string;
  set: (patch: Partial<SampleValues>) => void;
  reset: (key: string, values: SampleValues) => void;
}>((set) => ({
  values: blankSample,
  key: "",
  set: (patch) => set((state) => ({ values: { ...state.values, ...patch } })),
  reset: (key, values) => set({ key, values }),
}));

function validateSample(v: SampleValues): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!v.kind) errors.kind = "Choose a kind.";
  else if (!(KINDS as readonly string[]).includes(v.kind)) errors.kind = "Unknown kind.";
  if (!v.collectedAt.trim()) errors.collectedAt = "Collected at is required.";
  else if (!isZonedDateTime(v.collectedAt))
    errors.collectedAt = "Give a date and time with a zone, like 2026-11-30T14:05:00Z.";
  else if (Date.parse(v.collectedAt.trim().replace(" ", "T")) > Date.now())
    errors.collectedAt = "Collected at cannot be in the future.";
  if (!v.location.trim()) errors.location = "Location is required.";
  else if (v.location.length > 60) errors.location = "Location is at most 60 characters.";
  const t = v.temperature.trim();
  if (!t) errors.temperature = "Temperature is required.";
  else if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(t)) errors.temperature = "Temperature must be a number.";
  else if (Number(t) >= 8) errors.temperature = "Temperature must be below 8 °C.";
  else if (Number(t) < -90) errors.temperature = "Temperature cannot be below -90 °C.";
  if (v.notes.length > 4000) errors.notes = "Notes are at most 4000 characters.";
  return errors;
}

function toValues(s: Sample): SampleValues {
  return {
    kind: s.kind,
    collectedAt: s.collectedAt,
    location: s.location,
    temperature: String(s.temperature),
    notes: s.notes ?? "",
  };
}

export function SampleForm({ id }: { id?: string }) {
  const queryClient = useQueryClient();
  const existing = useQuery({
    queryKey: ["samples", "one", id],
    queryFn: () => api<Sample>("GET", `/samples/${id}`),
    enabled: id !== undefined,
  });
  const formKey = id ?? "new";
  const { values, key, set, reset } = useSampleDraft();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (id === undefined) {
      if (key !== "new") reset("new", blankSample);
    } else if (existing.data) {
      reset(id, toValues(existing.data));
    }
    // Reset when the page or the loaded row changes, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, existing.data]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id === undefined
        ? api<Sample>("POST", "/samples", body)
        : api<Sample>("PATCH", `/samples/${id}`, body),
    onSuccess: (sample) => {
      queryClient.setQueryData(["samples", "one", sample.id], sample);
      void queryClient.invalidateQueries({ queryKey: ["samples", "list"] });
      reset("", blankSample);
      navigate(`/samples/${sample.id}`);
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  if (id !== undefined && existing.isPending) return <Loading />;
  if (id !== undefined && existing.isError) {
    return <ErrorAlert path={P} message={errorMessage(existing.error)} />;
  }
  if (key !== formKey) return <Loading />;

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    const found = validateSample(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate({
      kind: values.kind,
      collectedAt: values.collectedAt.trim(),
      location: values.location,
      temperature: Number(values.temperature.trim()),
      notes: values.notes === "" ? null : values.notes,
    });
  }

  return (
    <div className="app-stack">
      <PageHeader
        title={id === undefined ? "New sample" : `Edit ${existing.data?.number ?? "sample"}`}
        description="Collection times need a zone; they are shown in UTC."
      />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          error={formError ? <span data-testid="samples-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="samples-submit" disabled={save.isPending}>
                {id === undefined ? "Create" : "Save"}
              </Button>
              <Button
                type="button"
                variant="quiet"
                onClick={() => navigate(id === undefined ? "/samples" : `/samples/${id}`)}
              >
                Cancel
              </Button>
            </>
          }
        >
          {existing.data ? (
            <div className="app-stack" style={{ gap: 2 }}>
              <span>{fieldLabel("number")}</span>
              <strong id="samples-field-number" data-testid="samples-field-number" className="app-mono">
                {existing.data.number}
              </strong>
            </div>
          ) : null}
          <SelectField
            label={fieldLabel("kind")}
            id="samples-field-kind"
            data-testid="samples-field-kind"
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
            label={fieldLabel("collectedAt")}
            id="samples-field-collectedAt"
            data-testid="samples-field-collectedAt"
            placeholder="2026-11-30T14:05:00Z"
            value={values.collectedAt}
            error={errors.collectedAt}
            onChange={(e) => set({ collectedAt: e.target.value })}
          />
          <TextField
            label={fieldLabel("location")}
            id="samples-field-location"
            data-testid="samples-field-location"
            value={values.location}
            error={errors.location}
            onChange={(e) => set({ location: e.target.value })}
          />
          <TextField
            type="text"
            inputMode="decimal"
            label={fieldLabel("temperature")}
            hint="Degrees Celsius, below 8 and not under -90."
            id="samples-field-temperature"
            data-testid="samples-field-temperature"
            value={values.temperature}
            error={errors.temperature}
            onChange={(e) => set({ temperature: e.target.value })}
          />
          <TextArea
            label={fieldLabel("notes")}
            id="samples-field-notes"
            data-testid="samples-field-notes"
            value={values.notes}
            error={errors.notes}
            rows={4}
            onChange={(e) => set({ notes: e.target.value })}
          />
        </Form>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- detail

const ACTIONS = [
  { action: "start", label: "Start" },
  { action: "report", label: "Report" },
  { action: "dispose", label: "Dispose" },
  { action: "archive", label: "Archive" },
  { action: "restore", label: "Restore" },
] as const;

const handlingColumns: TableColumn<Handling>[] = [
  {
    key: "handledBy",
    header: fieldLabel("handledBy"),
    cell: (h) => <Link to={`/handlings/${h.id}`}>{h.handledBy}</Link>,
  },
  { key: "handledAt", header: fieldLabel("handledAt") },
  { key: "step", header: fieldLabel("step") },
  { key: "note", header: fieldLabel("note") },
];

export function SampleDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const sample = useQuery({
    queryKey: ["samples", "one", id],
    queryFn: () => api<Sample>("GET", `/samples/${id}`),
  });
  const log = useQuery({
    queryKey: ["samples", "log", id],
    queryFn: () => api<Page<Handling>>("GET", `/samples/${id}/handlings`),
    enabled: sample.isSuccess,
  });
  const [actionError, setActionError] = useState("");
  useEffect(() => setActionError(""), [id]);

  const move = useMutation({
    mutationFn: (action: string) => api<Sample>("POST", `/samples/${id}/${action}`),
    onMutate: () => setActionError(""),
    onSuccess: (updated) => {
      queryClient.setQueryData(["samples", "one", id], updated);
      void queryClient.invalidateQueries({ queryKey: ["samples", "list"] });
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  if (sample.isPending) return <Loading />;
  if (sample.isError) return <ErrorAlert path={P} message={errorMessage(sample.error)} />;
  const s = sample.data;

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/samples">Samples</Link>}
        title={<span className="app-mono">{s.number}</span>}
        description={
          <span className="app-row">
            <Badge tone={statusTone(s.status)}>{s.status}</Badge>
            {s.archivedAt ? <Badge tone="neutral">archived</Badge> : null}
          </span>
        }
        actions={
          <Button data-testid="samples-edit" variant="secondary" onClick={() => navigate(`/samples/${id}/edit`)}>
            Edit
          </Button>
        }
      />
      {actionError ? <ErrorAlert path={P} message={actionError} /> : null}
      <Card>
        <DescriptionList
          data-testid="samples-detail"
          items={[
            { label: "Id", value: s.id },
            { label: fieldLabel("number"), value: s.number },
            { label: fieldLabel("kind"), value: s.kind },
            { label: fieldLabel("collectedAt"), value: s.collectedAt },
            { label: fieldLabel("location"), value: s.location },
            { label: fieldLabel("temperature"), value: show(s.temperature) },
            { label: fieldLabel("notes"), value: show(s.notes) },
            { label: fieldLabel("status"), value: s.status },
            { label: fieldLabel("archivedAt"), value: show(s.archivedAt) },
            { label: fieldLabel("handlingCount"), value: show(s.handlingCount) },
          ]}
        />
      </Card>
      <div className="app-row" aria-label="Moves">
        {ACTIONS.map(({ action, label }) => (
          <Button
            key={action}
            variant={action === "dispose" ? "danger" : "secondary"}
            data-testid={`samples-action-${action}`}
            disabled={move.isPending}
            onClick={() => move.mutate(action)}
          >
            {label}
          </Button>
        ))}
      </div>
      <PageHeader
        title="Handling log"
        description="Every handling, in the order it happened. Entries are never changed or removed."
        actions={
          <Button onClick={() => navigate(`/handlings/new?sampleId=${encodeURIComponent(id)}`)}>
            Log handling
          </Button>
        }
      />
      {log.isPending ? (
        <Loading />
      ) : log.isError ? (
        <ErrorAlert path="handlings" message={errorMessage(log.error)} />
      ) : (
        <DataTable
          path="handlings"
          columns={handlingColumns}
          rows={log.data.items}
          caption="Handling log"
          empty="Nothing logged yet."
        />
      )}
    </div>
  );
}
