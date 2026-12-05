import { useEffect, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import {
  Alert,
  Button,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  Pagination,
  SelectField,
  TextField,
} from "panel-frame-ui";
import {
  api,
  DataTable,
  errorText,
  label,
  Link,
  navigate,
  PAGE_SIZE,
  show,
  STEPS,
  useLocation,
  ZONED_TIME,
  type Column,
  type Handling,
  type Page,
  type Sample,
} from "./lib";
import { Loading } from "./samples";

function useSampleOptions() {
  return useQuery({
    queryKey: ["samples", "list", "options"],
    queryFn: () => api<Page<Sample>>("GET", "/samples?archived=include&limit=1000"),
  });
}

/* ---------------- list ---------------- */

const useHandlingFilter = create<{ handledBy: string; set: (v: string) => void }>((setState) => ({
  handledBy: "",
  set: (handledBy) => setState({ handledBy }),
}));

export function HandlingList() {
  const { search } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied = search.get("handledBy") ?? "";
  const { handledBy, set } = useHandlingFilter();
  useEffect(() => set(applied), [applied, set]);

  const params = new URLSearchParams();
  if (applied) params.set("handledBy", applied);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const query = useQuery({
    queryKey: ["handlings", "list", params.toString()],
    queryFn: () => api<Page<Handling>>("GET", `/handlings?${params.toString()}`),
  });
  const samples = useSampleOptions();
  const numbers = new Map((samples.data?.items ?? []).map((s) => [s.id, s.number]));

  function apply(event: FormEvent) {
    event.preventDefault();
    const v = handledBy.trim();
    navigate(v ? `/ui/handlings?handledBy=${encodeURIComponent(v)}` : "/ui/handlings");
  }
  function clear() {
    set("");
    navigate("/ui/handlings");
  }
  function goTo(n: number) {
    const next = new URLSearchParams(search);
    next.set("page", String(n));
    navigate(`/ui/handlings?${next.toString()}`);
  }

  const columns: Column<Handling>[] = [
    {
      key: "sampleId",
      header: "Sample",
      cell: (h) => <Link to={`/ui/handlings/${h.id}`}>{numbers.get(h.sampleId) ?? h.sampleId}</Link>,
    },
    { key: "handledBy", header: label("handledBy") },
    { key: "handledAt", header: label("handledAt") },
    { key: "step", header: label("step") },
    { key: "note", header: label("note") },
  ];
  const total = query.data?.total ?? 0;

  return (
    <div className="app-stack">
      <PageHeader
        title="Handlings"
        description="The audit trail: every time a sample was handled. Entries are never changed or removed."
        actions={
          <Button data-testid="handlings-new" onClick={() => navigate("/ui/handlings/new")}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter log entries"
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
          id="handlings-filter-handledBy"
          data-testid="handlings-filter-handledBy"
          label={label("handledBy")}
          value={handledBy}
          onChange={(e) => set(e.target.value)}
        />
      </FilterBar>
      {query.isPending || samples.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Alert tone="error" data-testid="handlings-alert">
          {errorText(query.error)}
        </Alert>
      ) : query.data.items.length === 0 ? (
        <div data-testid="handlings-empty">
          <EmptyState
            title={applied ? "No log entries match this filter" : "No log entries yet"}
            action={
              applied ? (
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <DataTable path="handlings" caption="Log entries" columns={columns} rows={query.data.items} />
          <div data-testid="handlings-pagination">
            <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))} onPageChange={goTo} />
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- detail ---------------- */

export function HandlingDetail({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["handlings", id],
    queryFn: () => api<Handling>("GET", `/handlings/${encodeURIComponent(id)}`),
  });
  const sampleId = query.data?.sampleId;
  const sample = useQuery({
    queryKey: ["samples", sampleId],
    queryFn: () => api<Sample>("GET", `/samples/${encodeURIComponent(sampleId ?? "")}`),
    enabled: Boolean(sampleId),
  });
  if (query.isPending || (sampleId && sample.isPending)) return <Loading />;
  if (query.isError)
    return (
      <div className="app-stack">
        <PageHeader title="Log entry" />
        <Alert tone="error" data-testid="handlings-alert">
          {errorText(query.error)}
        </Alert>
      </div>
    );
  const h = query.data;
  return (
    <div className="app-stack">
      <PageHeader eyebrow="Log entry" title={`${h.step} by ${h.handledBy}`} />
      <DescriptionList
        data-testid="handlings-detail"
        items={[
          { label: "Id", value: h.id },
          {
            label: "Sample",
            value: <Link to={`/ui/samples/${h.sampleId}`}>{sample.data?.number ?? h.sampleId}</Link>,
          },
          { label: label("handledBy"), value: show(h.handledBy) },
          { label: label("handledAt"), value: show(h.handledAt) },
          { label: label("step"), value: show(h.step) },
          { label: label("note"), value: show(h.note) },
        ]}
      />
    </div>
  );
}

/* ---------------- form ---------------- */

type HandlingDraft = { sampleId: string; handledBy: string; handledAt: string; step: string; note: string };
const blank: HandlingDraft = { sampleId: "", handledBy: "", handledAt: "", step: "", note: "" };

const useHandlingDraft = create<{
  values: HandlingDraft;
  errors: Partial<Record<keyof HandlingDraft, string>>;
  set: (field: keyof HandlingDraft, value: string) => void;
  reset: (values: HandlingDraft) => void;
  setErrors: (errors: Partial<Record<keyof HandlingDraft, string>>) => void;
}>((setState) => ({
  values: blank,
  errors: {},
  set: (field, value) => setState((s) => ({ values: { ...s.values, [field]: value } })),
  reset: (values) => setState({ values, errors: {} }),
  setErrors: (errors) => setState({ errors }),
}));

function checkHandling(v: HandlingDraft): Partial<Record<keyof HandlingDraft, string>> {
  const errors: Partial<Record<keyof HandlingDraft, string>> = {};
  if (!v.sampleId) errors.sampleId = "Choose a sample";
  const who = v.handledBy.trim();
  if (who.length < 2 || who.length > 80) errors.handledBy = "Handled by must be 2 to 80 characters";
  if (!v.handledAt.trim()) errors.handledAt = "Handled at is required";
  else if (!ZONED_TIME.test(v.handledAt.trim()))
    errors.handledAt = "Use a date-time with a time zone, like 2026-11-30T14:05:00Z";
  else if (Date.parse(v.handledAt.trim()) > Date.now()) errors.handledAt = "Handled at must not be in the future";
  if (!STEPS.includes(v.step)) errors.step = "Choose a step";
  if (v.note.length > 500) errors.note = "Note must be at most 500 characters";
  return errors;
}

export function HandlingForm() {
  const client = useQueryClient();
  const { search } = useLocation();
  const preset = search.get("sampleId") ?? "";
  const samples = useSampleOptions();
  const { values, errors, set, reset, setErrors } = useHandlingDraft();

  useEffect(() => {
    if (preset) set("sampleId", preset);
  }, [preset, set]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Handling>("POST", "/handlings", body),
    onSuccess: (data) => {
      client.setQueryData(["handlings", data.id], data);
      void client.invalidateQueries({ queryKey: ["handlings", "list"] });
      void client.invalidateQueries({ queryKey: ["samples"] });
      reset(blank);
      navigate(`/ui/handlings/${data.id}`);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = checkHandling(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate({
      sampleId: values.sampleId,
      handledBy: values.handledBy.trim(),
      handledAt: values.handledAt.trim(),
      step: values.step,
      note: values.note.trim() ? values.note : null,
    });
  }

  return (
    <div className="app-stack">
      <PageHeader eyebrow="Handlings" title="New log entry" />
      {samples.isError ? (
        <Alert tone="error" data-testid="handlings-alert">
          {errorText(samples.error)}
        </Alert>
      ) : null}
      <Form
        noValidate
        onSubmit={submit}
        busy={save.isPending}
        error={save.isError ? <span data-testid="handlings-form-error">{errorText(save.error)}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid="handlings-submit" disabled={save.isPending}>
              Create
            </Button>
            <Button type="button" variant="quiet" onClick={() => navigate("/ui/handlings")}>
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
          onChange={(e) => set("sampleId", e.target.value)}
        >
          <option value=""></option>
          {(samples.data?.items ?? []).map((s) => (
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
          onChange={(e) => set("handledBy", e.target.value)}
        />
        <TextField
          id="handlings-field-handledAt"
          data-testid="handlings-field-handledAt"
          label={label("handledAt")}
          hint="Date and time with its zone, e.g. 2026-11-30T14:05:00Z"
          value={values.handledAt}
          error={errors.handledAt}
          onChange={(e) => set("handledAt", e.target.value)}
        />
        <SelectField
          id="handlings-field-step"
          data-testid="handlings-field-step"
          label={label("step")}
          value={values.step}
          error={errors.step}
          onChange={(e) => set("step", e.target.value)}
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
          onChange={(e) => set("note", e.target.value)}
        />
      </Form>
    </div>
  );
}
