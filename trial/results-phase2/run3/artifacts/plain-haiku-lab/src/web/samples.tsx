import { Fragment, useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, KINDS, type Sample } from "./api";
import { HandlingTable } from "./handlings";
import { navigate, useLocationUrl, withQuery, Link } from "./router";
import { AlertBox, Busy, display, errorMessage, FieldShell, labelOf, Pagination } from "./shared";
import { useSample, useSampleList, useSampleLog } from "./data";

const PAGE_SIZE = 25;
const LIST_FIELDS = ["number", "kind", "collectedAt", "location", "temperature", "status", "handlingCount", "archivedAt"] as const;

interface Filters {
  q: string;
  kind: string;
  status: string;
  from: string;
  to: string;
  archived: boolean;
}

const NO_FILTERS: Filters = { q: "", kind: "", status: "", from: "", to: "", archived: false };

function filtersFrom(params: URLSearchParams): Filters {
  return {
    q: params.get("q") ?? "",
    kind: params.get("kind") ?? "",
    status: params.get("status") ?? "",
    from: params.get("collectedAt.gte") ?? "",
    to: params.get("collectedAt.lt") ?? "",
    archived: params.get("archived") === "include",
  };
}

function paramsFor(filters: Filters, page: number): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.status) params.set("status", filters.status);
  if (filters.from.trim()) params.set("collectedAt.gte", filters.from.trim());
  if (filters.to.trim()) params.set("collectedAt.lt", filters.to.trim());
  if (filters.archived) params.set("archived", "include");
  if (page > 1) params.set("page", String(page));
  return params;
}

/** The filter draft of the samples list: what the form shows before Apply. */
interface DraftState {
  draft: Filters;
  patch: (change: Partial<Filters>) => void;
  reset: (filters: Filters) => void;
}

const useSamplesDraft = create<DraftState>()((set) => ({
  draft: NO_FILTERS,
  patch: (change) => set((state) => ({ draft: { ...state.draft, ...change } })),
  reset: (filters) => set({ draft: filters }),
}));

export function SamplesList() {
  const url = useLocationUrl();
  const params = url.searchParams;
  const applied = filtersFrom(params);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const draft = useSamplesDraft((state) => state.draft);
  const patch = useSamplesDraft((state) => state.patch);
  const reset = useSamplesDraft((state) => state.reset);

  // The URL holds the applied filters; the draft follows it whenever it changes.
  useEffect(() => {
    reset(filtersFrom(new URLSearchParams(url.search)));
  }, [url.search, reset]);

  const query = paramsFor(applied, 1);
  query.set("limit", String(PAGE_SIZE));
  query.set("offset", String((page - 1) * PAGE_SIZE));
  const list = useSampleList(query.toString());

  const pageHref = (target: number) => withQuery("/ui/samples", paramsFor(applied, target));

  const onApply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(withQuery("/ui/samples", paramsFor(draft, 1)));
  };

  let body;
  if (list.isPending) {
    body = <Busy />;
  } else if (list.isError) {
    body = <AlertBox testId="samples-alert" error={list.error} />;
  } else if (list.data.items.length === 0) {
    body = (
      <div data-testid="samples-empty">
        No samples match. <button type="button" onClick={() => navigate("/ui/samples")}>Clear filters</button>
      </div>
    );
  } else {
    body = (
      <>
        <table data-testid="samples-table">
          <thead>
            <tr>
              {LIST_FIELDS.map((field) => (
                <th key={field}>{labelOf(field)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.data.items.map((sample) => (
              <tr key={sample.id} data-testid={`samples-row-${sample.id}`}>
                <td>
                  <Link to={`/ui/samples/${sample.id}`}>{sample.number}</Link>
                </td>
                <td>{sample.kind}</td>
                <td>{sample.collectedAt}</td>
                <td>{sample.location}</td>
                <td>{display(sample.temperature)}</td>
                <td>{sample.status}</td>
                <td>{sample.handlingCount}</td>
                <td>{display(sample.archivedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pagination
          testId="samples-pagination"
          page={page}
          total={list.data.total}
          pageSize={PAGE_SIZE}
          pageHref={pageHref}
        />
      </>
    );
  }

  return (
    <section>
      <div className="toolbar">
        <h1>Samples</h1>
        <button type="button" data-testid="samples-new" onClick={() => navigate("/ui/samples/new")}>
          New
        </button>
      </div>
      <form role="search" className="inline" onSubmit={onApply}>
        <FieldShell id="samples-search" label="Search">
          <input
            id="samples-search"
            data-testid="samples-search"
            type="search"
            value={draft.q}
            onChange={(event) => patch({ q: event.target.value })}
          />
        </FieldShell>
        <FieldShell id="samples-filter-kind" label="Kind">
          <select
            id="samples-filter-kind"
            data-testid="samples-filter-kind"
            value={draft.kind}
            onChange={(event) => patch({ kind: event.target.value })}
          >
            <option value="">Any</option>
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell id="samples-filter-status" label="Status">
          <select
            id="samples-filter-status"
            data-testid="samples-filter-status"
            value={draft.status}
            onChange={(event) => patch({ status: event.target.value })}
          >
            <option value="">Any</option>
            <option value="received">received</option>
            <option value="in-analysis">in-analysis</option>
            <option value="reported">reported</option>
            <option value="disposed">disposed</option>
          </select>
        </FieldShell>
        <FieldShell id="samples-filter-collectedAt-min" label="Collected at from">
          <input
            id="samples-filter-collectedAt-min"
            data-testid="samples-filter-collectedAt-min"
            type="text"
            placeholder="2026-11-01T00:00:00Z"
            value={draft.from}
            onChange={(event) => patch({ from: event.target.value })}
          />
        </FieldShell>
        <FieldShell id="samples-filter-collectedAt-max" label="Collected at to">
          <input
            id="samples-filter-collectedAt-max"
            data-testid="samples-filter-collectedAt-max"
            type="text"
            placeholder="2026-12-01T00:00:00Z"
            value={draft.to}
            onChange={(event) => patch({ to: event.target.value })}
          />
        </FieldShell>
        <label>
          <input
            id="samples-filter-archived"
            data-testid="samples-filter-archived"
            type="checkbox"
            checked={draft.archived}
            onChange={(event) => patch({ archived: event.target.checked })}
          />{" "}
          Include archived
        </label>
        <button type="submit">Apply</button>
        <button
          type="button"
          data-testid="samples-clear-filters"
          onClick={() => {
            reset(NO_FILTERS);
            navigate("/ui/samples");
          }}
        >
          Clear
        </button>
      </form>
      {body}
    </section>
  );
}

interface Values {
  kind: string;
  collectedAt: string;
  location: string;
  temperature: string;
  notes: string;
}

type ValueErrors = Partial<Record<keyof Values, string>>;

function valuesFrom(sample?: Sample): Values {
  if (!sample) return { kind: "", collectedAt: "", location: "", temperature: "", notes: "" };
  return {
    kind: sample.kind,
    collectedAt: sample.collectedAt,
    location: sample.location,
    temperature: String(sample.temperature),
    notes: sample.notes ?? "",
  };
}

function validate(values: Values): ValueErrors {
  const errors: ValueErrors = {};
  if (!values.kind) errors.kind = "Choose a kind";
  if (!values.collectedAt.trim()) errors.collectedAt = "Enter when it was collected";
  if (!values.location.trim()) errors.location = "Enter where it is stored";
  if (values.temperature.trim() === "" || !Number.isFinite(Number(values.temperature))) {
    errors.temperature = "Enter a temperature in degrees Celsius";
  }
  return errors;
}

/** The new-sample form, or the edit form when `sample` is given. */
export function SampleForm({ sample }: { sample?: Sample }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Values>(() => valuesFrom(sample));
  const [errors, setErrors] = useState<ValueErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      sample
        ? api<Sample>("PATCH", `/samples/${encodeURIComponent(sample.id)}`, body)
        : api<Sample>("POST", "/samples", body),
    onSuccess: (saved) => {
      queryClient.setQueryData(["samples", "one", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["samples"] });
      navigate(`/ui/samples/${saved.id}`);
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const set = (change: Partial<Values>) => setValues((current) => ({ ...current, ...change }));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    save.mutate({
      kind: values.kind,
      collectedAt: values.collectedAt.trim(),
      location: values.location.trim(),
      temperature: Number(values.temperature),
      notes: values.notes.trim() === "" ? null : values.notes,
    });
  };

  return (
    <form data-testid="samples-form" noValidate onSubmit={onSubmit}>
      <h1>{sample ? `Edit ${sample.number}` : "New sample"}</h1>
      {sample ? (
        <div className="field">
          <span className="field-label">{labelOf("number")}</span>
          <span id="samples-field-number" data-testid="samples-field-number">
            {sample.number}
          </span>
        </div>
      ) : null}
      {formError ? <div role="alert" data-testid="samples-form-error">{formError}</div> : null}
      <FieldShell id="samples-field-kind" label={labelOf("kind")} error={errors.kind}>
        <select
          id="samples-field-kind"
          data-testid="samples-field-kind"
          value={values.kind}
          aria-invalid={errors.kind ? true : undefined}
          onChange={(event) => set({ kind: event.target.value })}
        >
          <option value="" />
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </select>
      </FieldShell>
      <FieldShell id="samples-field-collectedAt" label={labelOf("collectedAt")} error={errors.collectedAt}>
        <input
          id="samples-field-collectedAt"
          data-testid="samples-field-collectedAt"
          type="text"
          placeholder="2026-11-30T14:05:00Z"
          aria-invalid={errors.collectedAt ? true : undefined}
          value={values.collectedAt}
          onChange={(event) => set({ collectedAt: event.target.value })}
        />
      </FieldShell>
      <FieldShell id="samples-field-location" label={labelOf("location")} error={errors.location}>
        <input
          id="samples-field-location"
          data-testid="samples-field-location"
          type="text"
          aria-invalid={errors.location ? true : undefined}
          value={values.location}
          onChange={(event) => set({ location: event.target.value })}
        />
      </FieldShell>
      <FieldShell id="samples-field-temperature" label={labelOf("temperature")} error={errors.temperature}>
        <input
          id="samples-field-temperature"
          data-testid="samples-field-temperature"
          type="text"
          aria-invalid={errors.temperature ? true : undefined}
          value={values.temperature}
          onChange={(event) => set({ temperature: event.target.value })}
        />
      </FieldShell>
      <FieldShell id="samples-field-notes" label={labelOf("notes")}>
        <textarea
          id="samples-field-notes"
          data-testid="samples-field-notes"
          value={values.notes}
          onChange={(event) => set({ notes: event.target.value })}
        />
      </FieldShell>
      <div>
        <button type="submit" data-testid="samples-submit" disabled={save.isPending}>
          {sample ? "Save" : "Create"}
        </button>
      </div>
    </form>
  );
}

export function SampleEdit({ id }: { id: string }) {
  const sample = useSample(id);
  if (sample.isPending) return <Busy />;
  if (sample.isError) return <AlertBox testId="samples-alert" error={sample.error} />;
  return <SampleForm sample={sample.data} />;
}

const ACTION_LABELS: Record<string, string> = {
  start: "Start",
  report: "Report",
  dispose: "Dispose",
  archive: "Archive",
  restore: "Restore",
};

/** The moves a sample may make now, from its status and archive state. */
function actionsFor(sample: Sample): string[] {
  if (sample.archivedAt !== null) return ["restore"];
  switch (sample.status) {
    case "received":
      return ["start", "dispose"];
    case "in-analysis":
      return ["report"];
    case "reported":
      return ["dispose", "archive"];
    case "disposed":
      return ["archive"];
  }
}

export function SampleDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const sample = useSample(id);
  const log = useSampleLog(id);
  const move = useMutation({
    mutationFn: (action: string) =>
      api<Sample>("POST", `/samples/${encodeURIComponent(id)}/${action}`),
    onSuccess: (saved) => {
      queryClient.setQueryData(["samples", "one", id], saved);
      void queryClient.invalidateQueries({ queryKey: ["samples"] });
    },
  });

  if (sample.isPending) return <Busy />;
  if (sample.isError) return <AlertBox testId="samples-alert" error={sample.error} />;
  const s = sample.data;
  const archived = s.archivedAt !== null;
  const rows: [string, string][] = [
    ["id", s.id],
    ["number", s.number],
    ["kind", s.kind],
    ["collectedAt", s.collectedAt],
    ["location", s.location],
    ["temperature", display(s.temperature)],
    ["notes", s.notes ?? ""],
    ["status", s.status],
    ["archivedAt", display(s.archivedAt)],
    ["handlingCount", String(s.handlingCount)],
  ];

  return (
    <section>
      <h1>{s.number}</h1>
      <div className="toolbar">
        {!archived ? (
          <button type="button" data-testid="samples-edit" onClick={() => navigate(`/ui/samples/${id}/edit`)}>
            Edit
          </button>
        ) : null}
        {actionsFor(s).map((action) => (
          <button
            key={action}
            type="button"
            data-testid={`samples-action-${action}`}
            disabled={move.isPending}
            onClick={() => move.mutate(action)}
          >
            {ACTION_LABELS[action]}
          </button>
        ))}
        {!archived && s.status !== "disposed" ? (
          <button
            type="button"
            data-testid="samples-log-handling"
            onClick={() => navigate(`/ui/handlings/new?sampleId=${encodeURIComponent(id)}`)}
          >
            Log handling
          </button>
        ) : null}
      </div>
      {move.isError ? <AlertBox testId="samples-alert" error={move.error} /> : null}
      <dl className="detail" data-testid="samples-detail">
        {rows.map(([field, value]) => (
          <Fragment key={field}>
            <dt>{labelOf(field)}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <h2>Handling log</h2>
      {log.isPending ? (
        <Busy />
      ) : log.isError ? (
        <AlertBox testId="handlings-alert" error={log.error} />
      ) : (
        <HandlingTable rows={log.data} showSample={false} numberOf={() => s.number} />
      )}
      <p>
        <Link to="/ui/samples">Back to the samples</Link>
      </p>
    </section>
  );
}
