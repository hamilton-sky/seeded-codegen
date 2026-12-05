import { Fragment, useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, STEPS, type Handling } from "./api";
import { useHandling, useHandlingList, useSampleOptions } from "./data";
import { navigate, useLocationUrl, withQuery, Link } from "./router";
import { AlertBox, Busy, display, errorMessage, FieldShell, labelOf, Pagination } from "./shared";

const PAGE_SIZE = 25;

function pageOf(params: URLSearchParams): number {
  return Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
}

function paramsFor(handledBy: string, page: number): URLSearchParams {
  const params = new URLSearchParams();
  if (handledBy.trim()) params.set("handledBy", handledBy.trim());
  if (page > 1) params.set("page", String(page));
  return params;
}

interface DraftState {
  handledBy: string;
  setHandledBy: (handledBy: string) => void;
}

/** The filter draft of the log list, before Apply. */
const useHandlingsDraft = create<DraftState>()((set) => ({
  handledBy: "",
  setHandledBy: (handledBy) => set({ handledBy }),
}));

/** A table of log entries. The sample column is left out on a sample's own page. */
export function HandlingTable({
  rows,
  showSample,
  numberOf,
}: {
  rows: Handling[];
  showSample: boolean;
  numberOf: (sampleId: string) => string;
}) {
  if (rows.length === 0) {
    return <div data-testid="handlings-empty">No log entries.</div>;
  }
  return (
    <table data-testid="handlings-table">
      <thead>
        <tr>
          <th>{labelOf("handledAt")}</th>
          {showSample ? <th>{labelOf("sampleId")}</th> : null}
          <th>{labelOf("handledBy")}</th>
          <th>{labelOf("step")}</th>
          <th>{labelOf("note")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} data-testid={`handlings-row-${row.id}`}>
            <td>
              <Link to={`/ui/handlings/${row.id}`}>{row.handledAt}</Link>
            </td>
            {showSample ? <td>{numberOf(row.sampleId)}</td> : null}
            <td>{row.handledBy}</td>
            <td>{row.step}</td>
            <td>{display(row.note)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function HandlingsList() {
  const url = useLocationUrl();
  const params = url.searchParams;
  const handledBy = params.get("handledBy") ?? "";
  const page = pageOf(params);
  const draft = useHandlingsDraft((state) => state.handledBy);
  const setDraft = useHandlingsDraft((state) => state.setHandledBy);

  useEffect(() => {
    setDraft(handledBy);
  }, [handledBy, setDraft]);

  const query = paramsFor(handledBy, 1);
  query.set("limit", String(PAGE_SIZE));
  query.set("offset", String((page - 1) * PAGE_SIZE));
  const list = useHandlingList(query.toString());
  const samples = useSampleOptions();
  const numberOf = (sampleId: string) =>
    samples.data?.items.find((sample) => sample.id === sampleId)?.number ?? sampleId;

  let body;
  if (list.isPending) {
    body = <Busy />;
  } else if (list.isError) {
    body = <AlertBox testId="handlings-alert" error={list.error} />;
  } else {
    body = (
      <>
        <HandlingTable rows={list.data.items} showSample numberOf={numberOf} />
        <Pagination
          testId="handlings-pagination"
          page={page}
          total={list.data.total}
          pageSize={PAGE_SIZE}
          pageHref={(target) => withQuery("/ui/handlings", paramsFor(handledBy, target))}
        />
      </>
    );
  }

  return (
    <section>
      <div className="toolbar">
        <h1>Handlings</h1>
        <button type="button" data-testid="handlings-new" onClick={() => navigate("/ui/handlings/new")}>
          New
        </button>
      </div>
      <form
        role="search"
        className="inline"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          navigate(withQuery("/ui/handlings", paramsFor(draft, 1)));
        }}
      >
        <FieldShell id="handlings-filter-handledBy" label={labelOf("handledBy")}>
          <input
            id="handlings-filter-handledBy"
            data-testid="handlings-filter-handledBy"
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </FieldShell>
        <button type="submit">Apply</button>
        <button
          type="button"
          data-testid="handlings-clear-filters"
          onClick={() => {
            setDraft("");
            navigate("/ui/handlings");
          }}
        >
          Clear
        </button>
      </form>
      {body}
    </section>
  );
}

export function HandlingForm() {
  const queryClient = useQueryClient();
  const url = useLocationUrl();
  const presetSample = url.searchParams.get("sampleId") ?? "";
  const samples = useSampleOptions();
  const [values, setValues] = useState({
    sampleId: presetSample,
    handledBy: "",
    handledAt: "",
    step: "",
    note: "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof values, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Handling>("POST", "/handlings", body),
    onSuccess: (saved) => {
      queryClient.setQueryData(["handlings", "one", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["handlings"] });
      void queryClient.invalidateQueries({ queryKey: ["samples"] });
      navigate(`/ui/handlings/${saved.id}`);
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const set = (change: Partial<typeof values>) => setValues((current) => ({ ...current, ...change }));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (!values.sampleId) found.sampleId = "Choose a sample";
    if (values.handledBy.trim().length < 2) found.handledBy = "Enter who handled it (2 to 80 characters)";
    if (!values.handledAt.trim()) found.handledAt = "Enter when it was handled, with its zone";
    if (!values.step) found.step = "Choose what was done";
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    save.mutate({
      sampleId: values.sampleId,
      handledBy: values.handledBy.trim(),
      handledAt: values.handledAt.trim(),
      step: values.step,
      note: values.note.trim() === "" ? null : values.note,
    });
  };

  return (
    <form data-testid="handlings-form" noValidate onSubmit={onSubmit}>
      <h1>New log entry</h1>
      {formError ? <div role="alert" data-testid="handlings-form-error">{formError}</div> : null}
      <FieldShell id="handlings-field-sampleId" label={labelOf("sampleId")} error={errors.sampleId}>
        <select
          id="handlings-field-sampleId"
          data-testid="handlings-field-sampleId"
          value={values.sampleId}
          aria-invalid={errors.sampleId ? true : undefined}
          onChange={(event) => set({ sampleId: event.target.value })}
        >
          <option value="" />
          {(samples.data?.items ?? []).map((sample) => (
            <option key={sample.id} value={sample.id}>
              {sample.number}
            </option>
          ))}
        </select>
      </FieldShell>
      <FieldShell id="handlings-field-handledBy" label={labelOf("handledBy")} error={errors.handledBy}>
        <input
          id="handlings-field-handledBy"
          data-testid="handlings-field-handledBy"
          type="text"
          aria-invalid={errors.handledBy ? true : undefined}
          value={values.handledBy}
          onChange={(event) => set({ handledBy: event.target.value })}
        />
      </FieldShell>
      <FieldShell id="handlings-field-handledAt" label={labelOf("handledAt")} error={errors.handledAt}>
        <input
          id="handlings-field-handledAt"
          data-testid="handlings-field-handledAt"
          type="text"
          placeholder="2026-12-01T09:00:00Z"
          aria-invalid={errors.handledAt ? true : undefined}
          value={values.handledAt}
          onChange={(event) => set({ handledAt: event.target.value })}
        />
      </FieldShell>
      <FieldShell id="handlings-field-step" label={labelOf("step")} error={errors.step}>
        <select
          id="handlings-field-step"
          data-testid="handlings-field-step"
          value={values.step}
          aria-invalid={errors.step ? true : undefined}
          onChange={(event) => set({ step: event.target.value })}
        >
          <option value="" />
          {STEPS.map((step) => (
            <option key={step} value={step}>
              {step}
            </option>
          ))}
        </select>
      </FieldShell>
      <FieldShell id="handlings-field-note" label={labelOf("note")}>
        <input
          id="handlings-field-note"
          data-testid="handlings-field-note"
          type="text"
          value={values.note}
          onChange={(event) => set({ note: event.target.value })}
        />
      </FieldShell>
      <div>
        <button type="submit" data-testid="handlings-submit" disabled={save.isPending}>
          Create
        </button>
      </div>
    </form>
  );
}

export function HandlingDetail({ id }: { id: string }) {
  const handling = useHandling(id);
  const samples = useSampleOptions();
  if (handling.isPending) return <Busy />;
  if (handling.isError) return <AlertBox testId="handlings-alert" error={handling.error} />;
  const h = handling.data;
  const sampleNumber = samples.data?.items.find((sample) => sample.id === h.sampleId)?.number ?? h.sampleId;
  const rows: [string, string][] = [
    ["id", h.id],
    ["sampleId", sampleNumber],
    ["handledBy", h.handledBy],
    ["handledAt", h.handledAt],
    ["step", h.step],
    ["note", display(h.note)],
  ];
  return (
    <section>
      <h1>Log entry</h1>
      <dl className="detail" data-testid="handlings-detail">
        {rows.map(([field, value]) => (
          <Fragment key={field}>
            <dt>{labelOf(field)}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <p>
        <Link to={`/ui/samples/${h.sampleId}`}>Back to the sample</Link>
      </p>
    </section>
  );
}
