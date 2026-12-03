import { useEffect, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorMessage } from "./api.ts";
import { formatValue, labelFor, refPathsOf, useRefNames, type Row } from "./format.ts";
import { Link, navigate, usePath } from "./router.ts";
import type { ResourceDef } from "./resources.ts";

const PAGE_SIZE = 20;

// Filter drafts: what the user has typed, which only reaches the list on Apply.
interface DraftState {
  values: Record<string, string>;
  setValue: (name: string, value: string) => void;
  replace: (values: Record<string, string>) => void;
}

function createDraft() {
  return create<DraftState>()((set) => ({
    values: {},
    setValue: (name, value) => set((state) => ({ values: { ...state.values, [name]: value } })),
    replace: (values) => set({ values }),
  }));
}

const drafts = new Map<string, ReturnType<typeof createDraft>>();

function draftFor(path: string): ReturnType<typeof createDraft> {
  let store = drafts.get(path);
  if (!store) {
    store = createDraft();
    drafts.set(path, store);
  }
  return store;
}

type ListBody = Row[] | { items: Row[]; total: number };

export function ListPage({ def }: { def: ResourceDef }) {
  const p = def.path;
  const url = new URL(usePath(), window.location.origin);
  const params = url.searchParams;
  const page = Math.max(1, Number(params.get("page")) || 1);

  const applied: Record<string, string> = {};
  for (const filter of def.filters) applied[filter.name] = params.get(filter.name) ?? "";

  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(applied)) {
    if (value) query.set(name, value);
  }
  if (def.paginated) {
    query.set("limit", String(PAGE_SIZE));
    query.set("offset", String((page - 1) * PAGE_SIZE));
  }

  const rowsQuery = useQuery({
    queryKey: ["rows", p, query.toString()],
    queryFn: () => api<ListBody>("GET", `${p}?${query.toString()}`),
  });
  const body = rowsQuery.data;
  const items: Row[] = body === undefined ? [] : Array.isArray(body) ? body : body.items;
  const total = body === undefined ? 0 : Array.isArray(body) ? body.length : body.total;

  const refName = useRefNames(refPathsOf(def.fields));
  const draft = draftFor(p);
  const values = draft((state) => state.values);
  const setValue = draft((state) => state.setValue);
  const replace = draft((state) => state.replace);
  const search = url.search;
  useEffect(() => {
    replace(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, search]);

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const filter of def.filters) {
      const value = draft.getState().values[filter.name];
      if (value) next.set(filter.name, value);
    }
    navigate(`/ui/${p}${next.toString() ? `?${next.toString()}` : ""}`);
  };

  const goToPage = (target: number) => {
    const next = new URLSearchParams(url.search);
    next.set("page", String(target));
    navigate(`${url.pathname}?${next.toString()}`);
  };

  const columns = def.fields.filter((field) => field.kind !== "longtext");
  const loaded = !rowsQuery.isPending && !rowsQuery.isError;
  const hasNext = page * PAGE_SIZE < total;

  return (
    <section className="page" aria-busy={rowsQuery.isPending || undefined}>
      <header className="page-head">
        <h1>{p}</h1>
        <button type="button" data-testid={`${p}-new`} onClick={() => navigate(`/ui/${p}/new`)}>
          New
        </button>
      </header>

      {def.filters.length > 0 ? (
        <form className="filters" onSubmit={apply}>
          {def.filters.map((filter) => {
            const id = `${p}-filter-${filter.name}`;
            return (
              <div className="field" key={filter.name}>
                <label htmlFor={id}>{labelFor(filter.name)}</label>
                {filter.kind === "boolean" ? (
                  <select
                    id={id}
                    data-testid={id}
                    value={values[filter.name] ?? ""}
                    onChange={(event) => setValue(filter.name, event.target.value)}
                  >
                    <option value="">Any</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                ) : (
                  <input
                    id={id}
                    data-testid={id}
                    type="text"
                    value={values[filter.name] ?? ""}
                    onChange={(event) => setValue(filter.name, event.target.value)}
                  />
                )}
              </div>
            );
          })}
          <button type="submit">Apply</button>
        </form>
      ) : null}

      {rowsQuery.isError ? (
        <div role="alert" data-testid={`${p}-alert`} className="alert">
          {errorMessage(rowsQuery.error)}
        </div>
      ) : null}

      {loaded && items.length === 0 ? <p data-testid={`${p}-empty`}>Nothing here yet.</p> : null}

      {loaded && items.length > 0 ? (
        <table data-testid={`${p}-table`}>
          <thead>
            <tr>
              {columns.map((field) => (
                <th key={field.name}>{labelFor(field.name)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} data-testid={`${p}-row-${row.id}`}>
                {columns.map((field, index) => {
                  const text = formatValue(field, row[field.name], refName);
                  return (
                    <td key={field.name}>
                      {index === 0 ? <Link to={`/ui/${p}/${row.id}`}>{text}</Link> : text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {def.paginated && loaded ? (
        <nav className="pagination" data-testid={`${p}-pagination`}>
          <button type="button" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
            Previous
          </button>
          <span className="pf-pagination-status">Page {page}</span>
          <button type="button" disabled={!hasNext} onClick={() => goToPage(page + 1)}>
            Next
          </button>
        </nav>
      ) : null}
    </section>
  );
}
