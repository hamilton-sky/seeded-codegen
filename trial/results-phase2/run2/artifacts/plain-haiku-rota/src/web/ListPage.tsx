import { useEffect, type FormEvent } from "react";
import { create } from "zustand";
import { useCollection, useLookups } from "./data.ts";
import { errorText } from "./api.ts";
import { Link, navigate, splitLocation, useLocationString } from "./router.tsx";
import {
  cellText,
  choicesOf,
  fieldLabel,
  type FilterDef,
  type Lookups,
  type ResourceDef,
  type ResourcePath,
  type Row,
} from "./resources.ts";

// Filter drafts: typed into the form, applied to the URL on Apply. One small store per resource.
type Draft = {
  values: Record<string, string>;
  setValue: (id: string, value: string) => void;
  replace: (values: Record<string, string>) => void;
};

function makeDraftStore() {
  return create<Draft>()((set) => ({
    values: {},
    setValue: (id, value) => set((s) => ({ values: { ...s.values, [id]: value } })),
    replace: (values) => set({ values }),
  }));
}

const drafts: Record<ResourcePath, ReturnType<typeof makeDraftStore>> = {
  volunteers: makeDraftStore(),
  shifts: makeDraftStore(),
  signups: makeDraftStore(),
};

// The URL's filter parameters, as the API reads them.
function urlFilters(def: ResourceDef, search: string): URLSearchParams {
  const incoming = new URLSearchParams(search);
  const out = new URLSearchParams();
  for (const f of def.filters) {
    const v = incoming.get(f.param);
    if (v) out.set(f.param, v);
  }
  return out;
}

export function ListPage({ def }: { def: ResourceDef }) {
  const [, search] = splitLocation(useLocationString());
  const params = urlFilters(def, search);
  const qs = params.toString();
  const list = useCollection(def.path, qs ? `?${qs}` : "");
  const lookups = useLookups();

  const useDraft = drafts[def.path];
  const values = useDraft((s) => s.values);
  const setValue = useDraft((s) => s.setValue);
  const replaceDraft = useDraft((s) => s.replace);

  // Keep the draft in step with the URL (on arrival, back and forward).
  useEffect(() => {
    const incoming = new URLSearchParams(search);
    const next: Record<string, string> = {};
    for (const f of def.filters) next[f.id] = incoming.get(f.param) ?? "";
    replaceDraft(next);
  }, [search, def, replaceDraft]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const f of def.filters) {
      const v = (values[f.id] ?? "").trim();
      if (v) next.set(f.param, v);
    }
    const out = next.toString();
    navigate(`/${def.path}${out ? `?${out}` : ""}`);
  };

  const clear = () => {
    replaceDraft({});
    navigate(`/${def.path}`);
  };

  const filtered = qs !== "";

  return (
    <section className="page">
      <header className="page-head">
        <h1>{def.title}</h1>
        <Link to={`/${def.path}/new`} testId={`${def.path}-new`} className="button primary">
          New
        </Link>
      </header>

      {def.filters.length > 0 && (
        <form role="search" className="filters" onSubmit={apply}>
          {def.filters.map((f) => (
            <FilterControl
              key={f.id}
              path={def.path}
              filter={f}
              lookups={lookups}
              value={values[f.id] ?? ""}
              onChange={(v) => setValue(f.id, v)}
            />
          ))}
          <button type="submit" className="button">
            Apply
          </button>
          <button type="button" className="button" data-testid={`${def.path}-clear-filters`} onClick={clear}>
            Clear
          </button>
        </form>
      )}

      <div aria-busy={list.isPending ? "true" : undefined}>
        {list.isPending && <div className="skeleton" />}
        {list.error && (
          <div role="alert" className="alert" data-testid={`${def.path}-alert`}>
            {errorText(list.error)}
          </div>
        )}
        {list.data && list.data.length === 0 && (
          <div className="empty" data-testid={`${def.path}-empty`}>
            {filtered ? "No rows match these filters." : `No ${def.title.toLowerCase()} yet.`}
          </div>
        )}
        {list.data && list.data.length > 0 && (
          <RowsTable path={def.path} columns={def.columns} rows={list.data} lookups={lookups} />
        )}
      </div>
    </section>
  );
}

function FilterControl({
  path,
  filter,
  lookups,
  value,
  onChange,
}: {
  path: string;
  filter: FilterDef;
  lookups: Lookups;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `${path}-filter-${filter.id}`;
  const choices = choicesOf(filter, lookups);
  return (
    <div className="field">
      <label htmlFor={id}>{filter.label}</label>
      {choices ? (
        <select id={id} data-testid={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Any</option>
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.text}
            </option>
          ))}
        </select>
      ) : (
        <input id={id} data-testid={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

export function RowsTable({
  path,
  columns,
  rows,
  lookups,
}: {
  path: string;
  columns: string[];
  rows: Row[];
  lookups: Lookups;
}) {
  return (
    <table className="table" data-testid={`${path}-table`}>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c} scope="col">
              {fieldLabel(c)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
            {columns.map((c, i) => (
              <td key={c}>
                {i === 0 ? <Link to={`/${path}/${row.id}`}>{cellText(c, row, lookups)}</Link> : cellText(c, row, lookups)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
