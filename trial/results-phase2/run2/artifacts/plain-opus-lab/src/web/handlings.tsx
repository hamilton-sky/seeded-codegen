import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  Pagination,
  SelectField,
  Skeleton,
  TextField,
} from "panel-frame-ui";
import { useEffect, type FormEvent } from "react";
import { create } from "zustand";
import {
  api,
  checkTime,
  DataTable,
  errorText,
  label,
  Link,
  navigate,
  PAGE_SIZE,
  show,
  STEPS,
  useLocation,
  type Handling,
  type Page,
  type Sample,
} from "./lib";

/** Every sample, archived too, to name the sample of a log entry by its number. */
function useAllSamples() {
  return useQuery({
    queryKey: ["samples", "all"],
    queryFn: () => api<Page<Sample>>("/samples?archived=include&limit=1000"),
  });
}

function useSampleNames(): { names: Map<string, string>; loading: boolean } {
  const all = useAllSamples();
  return { names: new Map((all.data?.items ?? []).map((s) => [s.id, s.number])), loading: all.isPending };
}

/* ---------------- list ---------------- */

const useWhoDraft = create<{ who: string; setWho: (who: string) => void }>((setState) => ({
  who: "",
  setWho: (who) => setState({ who }),
}));

export function HandlingsList() {
  const { search } = useLocation();
  const applied = search.get("handledBy") ?? "";
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const { who, setWho } = useWhoDraft();
  const { names, loading } = useSampleNames();

  useEffect(() => setWho(applied), [applied, setWho]);

  const params = new URLSearchParams();
  if (applied) params.set("handledBy", applied);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const query = useQuery({
    queryKey: ["handlings", "list", params.toString()],
    queryFn: () => api<Page<Handling>>(`/handlings?${params.toString()}`),
  });

  function url(handledBy: string, p = 1) {
    const q = new URLSearchParams();
    if (handledBy.trim()) q.set("handledBy", handledBy.trim());
    if (p > 1) q.set("page", String(p));
    const text = q.toString();
    return `/ui/handlings${text ? `?${text}` : ""}`;
  }

  function clear() {
    setWho("");
    navigate("/ui/handlings");
  }

  const columns = [
    {
      key: "sampleId",
      header: "Sample",
      cell: (h: Handling) => (
        <Link to={`/ui/handlings/${h.id}`} className="app-mono">
          {names.get(h.sampleId) ?? h.sampleId}
        </Link>
      ),
    },
    { key: "handledBy", header: label("handledBy") },
    { key: "handledAt", header: label("handledAt") },
    { key: "step", header: label("step") },
    { key: "note", header: label("note") },
  ];
  const pageCount = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="app-stack">
      <PageHeader
        title="Handling log"
        description="The audit trail: who handled which sample, when, and what they did. Entries are never changed."
        actions={
          <Button data-testid="handlings-new" onClick={() => navigate("/ui/handlings/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter the log"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          navigate(url(who));
        }}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="secondary" data-testid="handlings-clear-filters" onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        <TextField
          id="handlings-filter-handledBy"
          data-testid="handlings-filter-handledBy"
          label={label("handledBy")}
          value={who}
          onChange={(e) => setWho(e.target.value)}
        />
      </FilterBar>
      {query.isPending || loading ? (
        <div aria-busy="true" className="app-stack">
          <Skeleton style={{ height: 28 }} />
          <Skeleton style={{ height: 28 }} />
        </div>
      ) : query.isError ? (
        <Alert tone="error" data-testid="handlings-alert">
          {errorText(query.error)}
        </Alert>
      ) : query.data.items.length === 0 ? (
        <div data-testid="handlings-empty">
          {applied ? (
            <EmptyState
              title="No log entries match this filter"
              action={
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState title="The log is empty" description="Log a handling when someone handles a sample." />
          )}
        </div>
      ) : (
        <>
          <DataTable testid="handlings" caption="Handling log" columns={columns} rows={query.data.items} />
          <div data-testid="handlings-pagination">
            <Pagination page={page} pageCount={pageCount} onPageChange={(p) => navigate(url(applied, p))} />
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- form ---------------- */

type Draft = { sampleId: string; handledBy: string; handledAt: string; step: string; note: string };
type Errors = Partial<Record<keyof Draft, string>>;
const EMPTY: Draft = { sampleId: "", handledBy: "", handledAt: "", step: "", note: "" };

const useHandlingDraft = create<{
  values: Draft;
  errors: Errors;
  formError: string;
  set: (patch: Partial<Draft>) => void;
  load: (values: Draft) => void;
  fail: (errors: Errors, formError?: string) => void;
}>((setState) => ({
  values: EMPTY,
  errors: {},
  formError: "",
  set: (patch) => setState((s) => ({ values: { ...s.values, ...patch } })),
  load: (values) => setState({ values, errors: {}, formError: "" }),
  fail: (errors, formError = "") => setState({ errors, formError }),
}));

function validate(v: Draft): Errors {
  const errors: Errors = {};
  if (!v.sampleId) errors.sampleId = "Choose a sample";
  const who = v.handledBy.trim();
  if (!who) errors.handledBy = "Required";
  else if (v.handledBy.length < 2 || v.handledBy.length > 80) errors.handledBy = "From 2 to 80 characters";
  const time = checkTime(v.handledAt);
  if (time) errors.handledAt = time;
  if (!STEPS.includes(v.step)) errors.step = "Choose a step";
  if (v.note.length > 500) errors.note = "At most 500 characters";
  return errors;
}

export function HandlingForm() {
  const client = useQueryClient();
  const { search } = useLocation();
  const preset = search.get("sampleId") ?? "";
  const all = useAllSamples();
  const { values, errors, formError, set, load, fail } = useHandlingDraft();

  useEffect(() => load({ ...EMPTY, sampleId: preset }), [preset, load]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Handling>("/handlings", { method: "POST", body }),
    onSuccess: (row) => {
      client.setQueryData(["handlings", "one", row.id], row);
      void client.invalidateQueries({ queryKey: ["handlings"] });
      void client.invalidateQueries({ queryKey: ["samples"] });
      load(EMPTY);
      navigate(`/ui/handlings/${row.id}`);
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
      sampleId: values.sampleId,
      handledBy: values.handledBy,
      handledAt: values.handledAt.trim(),
      step: values.step,
      note: values.note === "" ? null : values.note,
    });
  }

  return (
    <div className="app-stack">
      <PageHeader title="Log a handling" description="Write down who handled a sample, when, and what they did." />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={save.isPending}
          error={formError ? <span data-testid="handlings-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="handlings-submit" disabled={save.isPending}>
                Create
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate("/ui/handlings")}>
                Cancel
              </Button>
            </>
          }
        >
          <SelectField
            id="handlings-field-sampleId"
            data-testid="handlings-field-sampleId"
            label="Sample"
            value={values.sampleId}
            error={errors.sampleId}
            onChange={(e) => set({ sampleId: e.target.value })}
          >
            <option value=""></option>
            {(all.data?.items ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.number}
              </option>
            ))}
          </SelectField>
          <TextField
            id="handlings-field-handledBy"
            data-testid="handlings-field-handledBy"
            label={label("handledBy")}
            value={values.handledBy}
            error={errors.handledBy}
            onChange={(e) => set({ handledBy: e.target.value })}
          />
          <TextField
            id="handlings-field-handledAt"
            data-testid="handlings-field-handledAt"
            label={label("handledAt")}
            hint="Date and time with its zone, e.g. 2026-11-30T14:05:00Z"
            value={values.handledAt}
            error={errors.handledAt}
            onChange={(e) => set({ handledAt: e.target.value })}
          />
          <SelectField
            id="handlings-field-step"
            data-testid="handlings-field-step"
            label={label("step")}
            value={values.step}
            error={errors.step}
            onChange={(e) => set({ step: e.target.value })}
          >
            <option value=""></option>
            {STEPS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </SelectField>
          <TextField
            id="handlings-field-note"
            data-testid="handlings-field-note"
            label={label("note")}
            value={values.note}
            error={errors.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </Form>
      </Card>
    </div>
  );
}

/* ---------------- detail ---------------- */

export function HandlingDetail({ id }: { id: string }) {
  const entry = useQuery({ queryKey: ["handlings", "one", id], queryFn: () => api<Handling>(`/handlings/${id}`) });
  const { names, loading } = useSampleNames();

  if (entry.isPending || loading) {
    return (
      <div aria-busy="true">
        <Skeleton style={{ height: 160 }} />
      </div>
    );
  }
  if (entry.isError) {
    return (
      <div className="app-stack">
        <PageHeader title="Log entry" />
        <Alert tone="error" data-testid="handlings-alert">
          {errorText(entry.error)}
        </Alert>
      </div>
    );
  }
  const h = entry.data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/ui/handlings">Handling log</Link>}
        title="Log entry"
        description="Log entries are part of the audit trail and are never changed or removed."
      />
      <Card>
        <DescriptionList
          data-testid="handlings-detail"
          items={[
            { label: "Id", value: h.id },
            {
              label: "Sample",
              value: <Link to={`/ui/samples/${h.sampleId}`}>{names.get(h.sampleId) ?? h.sampleId}</Link>,
            },
            { label: label("handledBy"), value: h.handledBy },
            { label: label("handledAt"), value: h.handledAt },
            { label: label("step"), value: h.step },
            { label: label("note"), value: show(h.note) },
          ]}
        />
      </Card>
    </div>
  );
}
