import { Fragment, useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Row } from "./api.ts";
import { DEF_BY_PATH, draftStores, labelFor, labelOf, PAGE_SIZE, type Child, type Def, type Field } from "./resources.ts";
import { Link, navigate, parseHref, usePath } from "./router.ts";

type Refs = Record<string, Map<string, string>>;

// People and licences, for showing and choosing references.
export function useRefs(): Refs {
  const people = useQuery({ queryKey: ["people", "refs"], queryFn: () => api<Row[]>("GET", "/people") });
  const licences = useQuery({ queryKey: ["licences", "refs"], queryFn: () => api<Row[]>("GET", "/licences") });
  return {
    people: new Map((people.data ?? []).map((r) => [r.id, String(r.fullName)])),
    licences: new Map((licences.data ?? []).map((r) => [r.id, String(r.product)])),
  };
}

function cellText(def: Def, name: string, row: Row, refs: Refs): string {
  const value = row[name];
  if (value === null || value === undefined || value === "") return "";
  const refPath = def.refs[name];
  if (refPath) return refs[refPath]?.get(String(value)) ?? String(value);
  return String(value);
}

function Loading() {
  return (
    <section className="panel" aria-busy="true">
      <p className="muted">loading…</p>
    </section>
  );
}

function AlertBox({ path, message }: { path: string; message: string }) {
  return (
    <div role="alert" data-testid={`${path}-alert`}>
      {message}
    </div>
  );
}

// ---------- list ----------

export function ListPage({ def }: { def: Def }) {
  const href = usePath();
  const { params } = parseHref(href);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const apiParams = new URLSearchParams();
  for (const f of def.filters) {
    for (const key of f.keys) {
      const value = params.get(key);
      if (value) apiParams.set(key, value);
    }
  }
  const q = params.get("q");
  if (def.search && q) apiParams.set("q", q);
  if (def.paged) {
    apiParams.set("limit", String(PAGE_SIZE));
    apiParams.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const query = apiParams.toString();
  const filtersActive = [...apiParams.keys()].some((k) => k !== "limit" && k !== "offset");

  const list = useQuery({
    queryKey: [def.path, "list", query],
    queryFn: () => api<any>("GET", `/${def.path}${query ? `?${query}` : ""}`),
  });
  const refs = useRefs();

  const data = list.data;
  const items: Row[] = Array.isArray(data) ? data : (data?.items ?? []);
  const total: number | undefined = data && !Array.isArray(data) ? data.total : undefined;

  const useDraft = draftStores[def.path];
  const draft = useDraft((s) => s.values);
  const replaceDraft = useDraft((s) => s.replace);
  const setDraft = useDraft((s) => s.setValue);
  useEffect(() => {
    const values: Record<string, string> = {};
    for (const key of apiKeys(def)) values[key] = params.get(key) ?? "";
    values.q = params.get("q") ?? "";
    replaceDraft(values); // refresh the draft whenever the URL changes
  }, [href]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(draft)) {
      if (value) next.set(key, value);
    }
    const qs = next.toString();
    navigate(`/ui/${def.path}${qs ? `?${qs}` : ""}`);
  }

  function goPage(n: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(n));
    navigate(`/ui/${def.path}?${next.toString()}`);
  }

  const hasFilterControls = def.filters.length > 0 || def.search;

  return (
    <section className="panel" aria-busy={list.isFetching || undefined} data-testid={`${def.path}-list`}>
      <div className="row">
        <h1>{labelOf(def.path)}</h1>
        {def.canCreate && (
          <button data-testid={`${def.path}-new`} onClick={() => navigate(`/ui/${def.path}/new`)}>
            New
          </button>
        )}
      </div>

      {hasFilterControls && (
        <form role="search" className="filters" onSubmit={applyFilters}>
          {def.search && (
            <label>
              Search
              <input
                type="search"
                name="q"
                id={`${def.path}-search`}
                data-testid={`${def.path}-search`}
                value={draft.q ?? ""}
                onChange={(e) => setDraft("q", e.target.value)}
              />
            </label>
          )}
          {def.filters.map((f) => {
            if (f.kind === "range") {
              const [fromKey, toKey] = f.keys;
              return (
                <Fragment key={f.name}>
                  <label>
                    {f.label} from
                    <input
                      type="text"
                      id={`${def.path}-filter-${f.name}-min`}
                      data-testid={`${def.path}-filter-${f.name}-min`}
                      placeholder="YYYY-MM-DD"
                      value={draft[fromKey] ?? ""}
                      onChange={(e) => setDraft(fromKey, e.target.value)}
                    />
                  </label>
                  <label>
                    {f.label} to
                    <input
                      type="text"
                      id={`${def.path}-filter-${f.name}-max`}
                      data-testid={`${def.path}-filter-${f.name}-max`}
                      placeholder="YYYY-MM-DD"
                      value={draft[toKey] ?? ""}
                      onChange={(e) => setDraft(toKey, e.target.value)}
                    />
                  </label>
                </Fragment>
              );
            }
            const key = f.keys[0];
            const options: [string, string][] =
              f.kind === "ref"
                ? Array.from(refs[f.ref ?? ""]?.entries() ?? [])
                : (f.options ?? []).map((o) => [o, o]);
            return (
              <label key={f.name}>
                {f.label}
                <select
                  id={`${def.path}-filter-${f.name}`}
                  data-testid={`${def.path}-filter-${f.name}`}
                  value={draft[key] ?? ""}
                  onChange={(e) => setDraft(key, e.target.value)}
                >
                  <option value="">Any</option>
                  {options.map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
          <button type="submit">Apply</button>
          <button type="button" data-testid={`${def.path}-clear-filters`} onClick={() => navigate(`/ui/${def.path}`)}>
            Clear
          </button>
        </form>
      )}

      {list.isPending && <p className="muted">loading…</p>}
      {list.error && <AlertBox path={def.path} message={(list.error as Error).message} />}
      {!list.isPending && !list.error && items.length === 0 && (
        <div data-testid={`${def.path}-empty`}>
          {filtersActive ? (
            <>
              <p>No rows match these filters.</p>
              <button onClick={() => navigate(`/ui/${def.path}`)}>Clear filters</button>
            </>
          ) : (
            <p>Nothing here yet.</p>
          )}
        </div>
      )}
      {!list.error && items.length > 0 && (
        <table data-testid={`${def.path}-table`}>
          <thead>
            <tr>
              {def.shown.map((name) => (
                <th key={name}>{labelFor(def, name)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} data-testid={`${def.path}-row-${row.id}`}>
                {def.shown.map((name, i) => {
                  const text = cellText(def, name, row, refs);
                  return (
                    <td key={name}>{i === 0 ? <Link to={`/ui/${def.path}/${row.id}`}>{text}</Link> : text}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {def.paged && (
        <nav className="pagination" data-testid={`${def.path}-pagination`}>
          <button disabled={page <= 1} onClick={() => goPage(page - 1)}>
            Previous
          </button>
          <span className="pf-pagination-status">Page {page}</span>
          <button disabled={total !== undefined && page * PAGE_SIZE >= total} onClick={() => goPage(page + 1)}>
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

function apiKeys(def: Def): string[] {
  return def.filters.flatMap((f) => f.keys);
}

// ---------- form ----------

function toValues(def: Def, row: Row | undefined, params: URLSearchParams): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of def.fields) {
    const fromRow = row?.[f.name];
    values[f.name] = fromRow === null || fromRow === undefined ? (params.get(f.name) ?? "") : String(fromRow);
  }
  return values;
}

function toPayload(def: Def, values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of def.fields) {
    const raw = (values[f.name] ?? "").trim();
    out[f.name] = payloadValue(f, raw);
  }
  return out;
}

function payloadValue(f: Field, raw: string): unknown {
  if (f.kind === "number") {
    if (raw === "") return "";
    return /^-?\d+$/.test(raw) ? Number(raw) : raw; // a bad number is left for the check to report
  }
  if (f.kind === "select" && f.ref) return raw === "" ? (f.required ? "" : null) : raw;
  if (raw === "") return f.required ? "" : null;
  return raw;
}

export function FormPage({ def, id }: { def: Def; id?: string }) {
  const href = usePath();
  const { params } = parseHref(href);
  const existing = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: id !== undefined,
  });
  const refs = useRefs();

  if (id !== undefined && existing.isPending) return <Loading />;
  if (id !== undefined && existing.error) {
    return <AlertBox path={def.path} message={(existing.error as Error).message} />;
  }
  const initial = toValues(def, existing.data, params);
  return (
    <FormInner key={`${def.path}-${id ?? "new"}`} def={def} id={id} initial={initial} refs={refs} />
  );
}

function FormInner({ def, id, initial, refs }: { def: Def; id?: string; initial: Record<string, string>; refs: Refs }) {
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const qc = useQueryClient();

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      id === undefined
        ? api<Row>("POST", `/${def.path}`, payload)
        : api<Row>("PATCH", `/${def.path}/${id}`, payload),
    onSuccess: (row) => {
      qc.invalidateQueries();
      navigate(`/ui/${def.path}/${row.id}`);
    },
    onError: (e) => setFormError((e as Error).message),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const payload = toPayload(def, values);
    const parsed = def.schema.safeParse(payload);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    save.mutate(payload);
  }

  return (
    <section className="panel">
      <h1>{id === undefined ? `New ${def.singular}` : `Edit ${def.singular}`}</h1>
      {formError && (
        <div role="alert" data-testid={`${def.path}-form-error`}>
          {formError}
        </div>
      )}
      <form onSubmit={onSubmit} noValidate>
        {def.fields.map((f) => {
          const controlId = `${def.path}-field-${f.name}`;
          const error = fieldErrors[f.name];
          const common = {
            id: controlId,
            "data-testid": controlId,
            "aria-invalid": error ? true : undefined,
            "aria-describedby": error ? `${controlId}-error` : undefined,
            value: values[f.name] ?? "",
            onChange: (e: { target: { value: string } }) =>
              setValues((v) => ({ ...v, [f.name]: e.target.value })),
          };
          let control;
          if (f.kind === "select") {
            const options: [string, string][] = f.ref
              ? Array.from(refs[f.ref]?.entries() ?? [])
              : (f.options ?? []).map((o) => [o, o]);
            control = (
              <select {...common}>
                <option value="" />
                {options.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>
            );
          } else {
            control = <input {...common} type={f.kind === "email" ? "email" : "text"} />;
          }
          return (
            <div className="field" key={f.name}>
              <label htmlFor={controlId}>{labelFor(def, f.name)}</label>
              {control}
              {error && (
                <div id={`${controlId}-error`} className="error">
                  {error}
                </div>
              )}
            </div>
          );
        })}
        <div className="actions">
          <button type="submit" data-testid={`${def.path}-submit`} disabled={save.isPending}>
            {id === undefined ? "Create" : "Save"}
          </button>
          <Link to={id === undefined ? `/ui/${def.path}` : `/ui/${def.path}/${id}`}>Cancel</Link>
        </div>
      </form>
    </section>
  );
}

// ---------- detail ----------

export function DetailPage({ def, id }: { def: Def; id: string }) {
  const qc = useQueryClient();
  const row = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });
  const refs = useRefs();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: () => {
      qc.invalidateQueries();
      navigate(`/ui/${def.path}`);
    },
    onError: (e) => {
      setConfirming(false);
      setActionError((e as Error).message);
    },
  });

  const move = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${def.path}/${id}/${name}`),
    onSuccess: (updated) => {
      setActionError(null);
      qc.setQueryData([def.path, "one", id], updated);
      qc.invalidateQueries({ queryKey: [def.path] });
    },
    onError: (e) => setActionError((e as Error).message),
  });

  if (row.isPending) return <Loading />;
  if (row.error) return <AlertBox path={def.path} message={(row.error as Error).message} />;
  const data = row.data;
  const message = actionError;

  return (
    <section className="panel">
      <h1>
        {def.singular} {cellText(def, def.shown[0], data, refs)}
      </h1>
      {message && <AlertBox path={def.path} message={message} />}
      <dl className="detail" data-testid={`${def.path}-detail`}>
        <dt>Id</dt>
        <dd>{data.id}</dd>
        {def.shown.map((name) => (
          <Fragment key={name}>
            <dt>{labelFor(def, name)}</dt>
            <dd>{cellText(def, name, data, refs)}</dd>
          </Fragment>
        ))}
      </dl>

      <div className="actions">
        {def.canEdit && (
          <button data-testid={`${def.path}-edit`} onClick={() => navigate(`/ui/${def.path}/${id}/edit`)}>
            Edit
          </button>
        )}
        {def.canDelete && (
          <button className="danger" data-testid={`${def.path}-delete`} onClick={() => setConfirming(true)}>
            Delete
          </button>
        )}
        {def.moves.map((m) => (
          <button
            key={m.name}
            data-testid={`${def.path}-action-${m.name}`}
            disabled={move.isPending}
            onClick={() => move.mutate(m.name)}
          >
            {m.label}
          </button>
        ))}
      </div>

      {confirming && (
        <dialog open aria-label={`Delete this ${def.singular}?`}>
          <p>Delete this {def.singular}? This cannot be undone.</p>
          <div className="actions">
            <button className="danger" data-testid={`${def.path}-confirm-delete`} onClick={() => remove.mutate()}>
              Delete
            </button>
            <button onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </dialog>
      )}

      {def.children.map((child) => (
        <ChildTable key={child.path} parent={def} parentId={id} child={child} refs={refs} />
      ))}
    </section>
  );
}

function ChildTable({ parent, parentId, child, refs }: { parent: Def; parentId: string; child: Child; refs: Refs }) {
  const childDef = DEF_BY_PATH[child.path];
  const rows = useQuery({
    queryKey: [parent.path, parentId, child.path],
    queryFn: () => api<Row[]>("GET", `/${parent.path}/${parentId}/${child.path}`),
  });
  const items = rows.data ?? [];
  const parentField = childDef.fields.find((f) => childDef.refs[f.name] === parent.path);

  return (
    <section aria-busy={rows.isPending || undefined}>
      <div className="row">
        <h2>{labelOf(child.path)}</h2>
        {childDef.canCreate && parentField && (
          <button
            data-testid={`${child.path}-new`}
            onClick={() => navigate(`/ui/${child.path}/new?${parentField.name}=${encodeURIComponent(parentId)}`)}
          >
            New
          </button>
        )}
      </div>
      {rows.error && <AlertBox path={child.path} message={(rows.error as Error).message} />}
      {!rows.isPending && !rows.error && items.length === 0 && (
        <div data-testid={`${child.path}-empty`}>None yet.</div>
      )}
      {items.length > 0 && (
        <table data-testid={`${child.path}-table`}>
          <thead>
            <tr>
              {child.columns.map((name) => (
                <th key={name}>{labelFor(childDef, name)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} data-testid={`${child.path}-row-${row.id}`}>
                {child.columns.map((name, i) => {
                  const text = cellText(childDef, name, row, refs);
                  return (
                    <td key={name}>
                      {i === 0 ? <Link to={`/ui/${child.path}/${row.id}`}>{text}</Link> : text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
