import { useEffect, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { Alert, Button, EmptyState, FilterBar, PageHeader, Pagination, TextField } from "panel-frame-ui";
import { api } from "./api.ts";
import { Busy, DataTable, errorMessage, useRefs } from "./common.tsx";
import { navigate } from "./router.tsx";
import { PAGE_SIZE, type ResourceDef, type Row } from "./resources.ts";

/** The filter drafts of one list page: what is typed but not yet applied. */
type FilterState = {
  drafts: Record<string, string>;
  set: (name: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
};

const stores = new Map<string, UseBoundStore<StoreApi<FilterState>>>();
function filterStore(path: string) {
  let store = stores.get(path);
  if (!store) {
    store = create<FilterState>((set) => ({
      drafts: {},
      set: (name, value) => set((s) => ({ drafts: { ...s.drafts, [name]: value } })),
      reset: (values) => set({ drafts: values }),
    }));
    stores.set(path, store);
  }
  return store;
}

/** The query parameter names a list's filters use. */
function paramNames(def: ResourceDef): string[] {
  const names: string[] = [];
  if (def.search) names.push("q");
  for (const f of def.filters) {
    if (f.range) names.push(`${f.name}.gte`, `${f.name}.lt`);
    else names.push(f.name);
  }
  return names;
}

export function ListPage({ def, search }: { def: ResourceDef; search: URLSearchParams }) {
  const names = paramNames(def);
  const applied: Record<string, string> = {};
  for (const n of names) {
    const v = search.get(n);
    if (v) applied[n] = v;
  }
  const appliedKey = JSON.stringify(applied);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const store = filterStore(def.path);
  const drafts = store((s) => s.drafts);
  const setDraft = store((s) => s.set);
  const resetDrafts = store((s) => s.reset);

  useEffect(() => {
    resetDrafts(JSON.parse(appliedKey) as Record<string, string>);
  }, [appliedKey, resetDrafts]);

  const apiParams = new URLSearchParams(applied);
  if (def.paginated) {
    apiParams.set("limit", String(PAGE_SIZE));
    apiParams.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const qs = apiParams.toString();
  const list = useQuery({
    queryKey: [def.path, "list", qs],
    queryFn: async () => {
      const data = await api<Row[] | { items: Row[]; total: number }>("GET", `/${def.path}${qs ? `?${qs}` : ""}`);
      return Array.isArray(data) ? { items: data, total: data.length } : data;
    },
  });
  const refs = useRefs(def);

  const go = (values: Record<string, string>, nextPage = 1) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(values)) if (v.trim()) p.set(k, v.trim());
    if (nextPage > 1) p.set("page", String(nextPage));
    const s = p.toString();
    navigate(`/${def.path}${s ? `?${s}` : ""}`);
  };

  const onApply = (e: FormEvent) => {
    e.preventDefault();
    go(drafts);
  };
  const clear = () => {
    resetDrafts({});
    go({});
  };
  const filtered = Object.keys(applied).length > 0;
  const hasFilters = names.length > 0;
  const pageCount = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;

  const control = (param: string, label: string, testid: string) => (
    <TextField
      key={param}
      id={testid}
      data-testid={testid}
      label={label}
      type={param === "q" ? "search" : "text"}
      value={drafts[param] ?? ""}
      onChange={(e) => setDraft(param, e.target.value)}
    />
  );

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="IT assets"
        title={def.title}
        actions={
          <Button data-testid={`${def.path}-new`} onClick={() => navigate(`/${def.path}/new`)}>
            New
          </Button>
        }
      />
      {hasFilters ? (
        <FilterBar
          label={`Filter ${def.title.toLowerCase()}`}
          className="app-filters"
          onSubmit={onApply}
          actions={
            <>
              <Button type="submit">Apply</Button>
              <Button type="button" variant="secondary" data-testid={`${def.path}-clear-filters`} onClick={clear}>
                Clear
              </Button>
            </>
          }
        >
          {def.search ? control("q", "Search", `${def.path}-search`) : null}
          {def.filters.flatMap((f) =>
            f.range
              ? [
                  control(`${f.name}.gte`, `${f.label} from`, `${def.path}-filter-${f.name}-min`),
                  control(`${f.name}.lt`, `${f.label} to`, `${def.path}-filter-${f.name}-max`),
                ]
              : [control(f.name, f.label, `${def.path}-filter-${f.name}`)],
          )}
        </FilterBar>
      ) : null}
      {list.isPending || refs.pending ? (
        <Busy />
      ) : list.isError ? (
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {errorMessage(list.error)}
        </Alert>
      ) : list.data.items.length === 0 ? (
        <div data-testid={`${def.path}-empty`}>
          <EmptyState
            title={filtered ? `No ${def.title.toLowerCase()} match these filters` : `No ${def.title.toLowerCase()} yet`}
            description={filtered ? "Try other filters, or clear them." : `Add the first one with New.`}
            action={
              filtered ? (
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <DataTable def={def} rows={list.data.items} name={refs.name} caption={def.title} />
          {def.paginated ? (
            <div data-testid={`${def.path}-pagination`}>
              <Pagination page={page} pageCount={pageCount} onPageChange={(n) => go(applied, n)} />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
