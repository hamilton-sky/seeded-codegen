import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  Pagination,
  SelectField,
  TextField,
  type TableColumn,
} from "panel-frame-ui";
import { useEffect, useState, type FormEvent } from "react";
import { create } from "zustand";
import { api, errorMessage, isZonedDateTime, STEPS, type Handling, type Page, type Sample } from "./api";
import { Link, navigate, useLocation } from "./router";
import { DataTable, ErrorAlert, fieldLabel, Loading, show } from "./ui";

const PAGE_SIZE = 25;
const P = "handlings";

// ---------------------------------------------------------------- list

const useHandlingFilters = create<{ handledBy: string; set: (value: string) => void }>((set) => ({
  handledBy: "",
  set: (handledBy) => set({ handledBy }),
}));

const columns: TableColumn<Handling>[] = [
  {
    key: "sampleId",
    header: "Sample",
    cell: (h) => (
      <Link to={`/handlings/${h.id}`} className="app-mono">
        {h.sampleNumber ?? h.sampleId}
      </Link>
    ),
  },
  { key: "handledBy", header: fieldLabel("handledBy") },
  { key: "handledAt", header: fieldLabel("handledAt") },
  { key: "step", header: fieldLabel("step") },
  { key: "note", header: fieldLabel("note") },
];

export function HandlingsList() {
  const { search } = useLocation();
  const appliedBy = search.get("handledBy") ?? "";
  const { handledBy, set } = useHandlingFilters();
  useEffect(() => set(appliedBy), [appliedBy, set]);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);

  const apiParams = new URLSearchParams();
  if (appliedBy) apiParams.set("handledBy", appliedBy);
  apiParams.set("limit", String(PAGE_SIZE));
  apiParams.set("offset", String((page - 1) * PAGE_SIZE));
  const query = useQuery({
    queryKey: ["handlings", "list", apiParams.toString()],
    queryFn: () => api<Page<Handling>>("GET", `/handlings?${apiParams.toString()}`),
  });

  function to(by: string, nextPage: number): string {
    const params = new URLSearchParams();
    if (by.trim()) params.set("handledBy", by.trim());
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    return qs ? `/handlings?${qs}` : "/handlings";
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    navigate(to(handledBy, 1));
  }

  function clear() {
    set("");
    navigate("/handlings");
  }

  const pageCount = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="app-stack">
      <PageHeader
        title="Handling log"
        description="The audit trail: who handled which sample, and when."
        actions={
          <Button data-testid="handlings-new" onClick={() => navigate("/handlings/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter the log"
        onSubmit={apply}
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
          label={fieldLabel("handledBy")}
          id="handlings-filter-handledBy"
          data-testid="handlings-filter-handledBy"
          value={handledBy}
          onChange={(e) => set(e.target.value)}
        />
      </FilterBar>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorAlert path={P} message={errorMessage(query.error)} />
      ) : query.data.items.length === 0 ? (
        <div data-testid="handlings-empty">
          <EmptyState
            title={appliedBy ? "No log entries by this person" : "Nothing logged yet"}
            action={
              appliedBy ? (
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <DataTable path={P} columns={columns} rows={query.data.items} caption="Handling log" />
          <div data-testid="handlings-pagination">
            <Pagination
              page={page}
              pageCount={pageCount}
              onPageChange={(n) => navigate(to(appliedBy, n))}
              label="Log pages"
            />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- form

type HandlingValues = {
  sampleId: string;
  handledBy: string;
  handledAt: string;
  step: string;
  note: string;
};

const blank: HandlingValues = { sampleId: "", handledBy: "", handledAt: "", step: "", note: "" };

const useHandlingDraft = create<{
  values: HandlingValues;
  set: (patch: Partial<HandlingValues>) => void;
  reset: (values: HandlingValues) => void;
}>((set) => ({
  values: blank,
  set: (patch) => set((state) => ({ values: { ...state.values, ...patch } })),
  reset: (values) => set({ values }),
}));

function validate(v: HandlingValues): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!v.sampleId) errors.sampleId = "Choose a sample.";
  const by = v.handledBy.trim();
  if (!by) errors.handledBy = "Handled by is required.";
  else if (by.length < 2 || v.handledBy.length > 80)
    errors.handledBy = "Handled by is 2 to 80 characters.";
  if (!v.handledAt.trim()) errors.handledAt = "Handled at is required.";
  else if (!isZonedDateTime(v.handledAt))
    errors.handledAt = "Give a date and time with a zone, like 2026-11-30T14:05:00Z.";
  else if (Date.parse(v.handledAt.trim().replace(" ", "T")) > Date.now())
    errors.handledAt = "Handled at cannot be in the future.";
  if (!v.step) errors.step = "Choose a step.";
  if (v.note.length > 500) errors.note = "A note is at most 500 characters.";
  return errors;
}

export function HandlingForm() {
  const queryClient = useQueryClient();
  const { search } = useLocation();
  const presetSample = search.get("sampleId") ?? "";
  const { values, set, reset } = useHandlingDraft();
  const [ready, setReady] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  useEffect(() => {
    reset({ ...blank, sampleId: presetSample });
    setReady(true);
  }, [presetSample, reset]);

  const samples = useQuery({
    queryKey: ["samples", "list", "options"],
    queryFn: () => api<Page<Sample>>("GET", "/samples?archived=include&limit=1000"),
  });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Handling>("POST", "/handlings", body),
    onSuccess: (handling) => {
      queryClient.setQueryData(["handlings", "one", handling.id], handling);
      void queryClient.invalidateQueries({ queryKey: ["handlings", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["samples"] });
      reset(blank);
      navigate(`/handlings/${handling.id}`);
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  if (!ready) return <Loading />;

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate({
      sampleId: values.sampleId,
      handledBy: values.handledBy.trim(),
      handledAt: values.handledAt.trim(),
      step: values.step,
      note: values.note === "" ? null : values.note,
    });
  }

  return (
    <div className="app-stack">
      <PageHeader title="Log a handling" description="Log entries are final: they can never be changed or removed." />
      {samples.isError ? <ErrorAlert path={P} message={errorMessage(samples.error)} /> : null}
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          error={formError ? <span data-testid="handlings-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="handlings-submit" disabled={save.isPending}>
                Create
              </Button>
              <Button
                type="button"
                variant="quiet"
                onClick={() => navigate(presetSample ? `/samples/${presetSample}` : "/handlings")}
              >
                Cancel
              </Button>
            </>
          }
        >
          <SelectField
            label="Sample"
            id="handlings-field-sampleId"
            data-testid="handlings-field-sampleId"
            value={values.sampleId}
            error={errors.sampleId}
            onChange={(e) => set({ sampleId: e.target.value })}
          >
            <option value=""></option>
            {(samples.data?.items ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.number}
              </option>
            ))}
            {values.sampleId && samples.data && !samples.data.items.some((s) => s.id === values.sampleId) ? (
              <option value={values.sampleId}>{values.sampleId}</option>
            ) : null}
          </SelectField>
          <TextField
            label={fieldLabel("handledBy")}
            id="handlings-field-handledBy"
            data-testid="handlings-field-handledBy"
            value={values.handledBy}
            error={errors.handledBy}
            onChange={(e) => set({ handledBy: e.target.value })}
          />
          <TextField
            label={fieldLabel("handledAt")}
            id="handlings-field-handledAt"
            data-testid="handlings-field-handledAt"
            placeholder="2026-11-30T14:05:00Z"
            value={values.handledAt}
            error={errors.handledAt}
            onChange={(e) => set({ handledAt: e.target.value })}
          />
          <SelectField
            label={fieldLabel("step")}
            id="handlings-field-step"
            data-testid="handlings-field-step"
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
            label={fieldLabel("note")}
            id="handlings-field-note"
            data-testid="handlings-field-note"
            value={values.note}
            error={errors.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </Form>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- detail

export function HandlingDetail({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["handlings", "one", id],
    queryFn: () => api<Handling>("GET", `/handlings/${id}`),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorAlert path={P} message={errorMessage(query.error)} />;
  const h = query.data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/handlings">Handling log</Link>}
        title={`${h.step} by ${h.handledBy}`}
        description="This entry is part of the audit trail and cannot be changed."
      />
      <Card>
        <DescriptionList
          data-testid="handlings-detail"
          items={[
            { label: "Id", value: h.id },
            {
              label: "Sample",
              value: <Link to={`/samples/${h.sampleId}`}>{h.sampleNumber ?? h.sampleId}</Link>,
            },
            { label: fieldLabel("handledBy"), value: h.handledBy },
            { label: fieldLabel("handledAt"), value: h.handledAt },
            { label: fieldLabel("step"), value: h.step },
            { label: fieldLabel("note"), value: show(h.note) },
          ]}
        />
      </Card>
    </div>
  );
}
