import { useEffect, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import {
  Alert,
  Button,
  EmptyState,
  FilterBar,
  PageHeader,
  Pagination,
  TextField,
} from "panel-frame-ui";
import { api, errorMessage, type Page, type Row } from "./api";
import { Busy, RowsTable } from "./components";
import { useLookups } from "./queries";
import { labelOf, PAGE_SIZE, type ResourceDef, type ResourcePath } from "./resources";
import { navigate, useLocation } from "./router";

type FilterState = {
  drafts: Record<string, string>;
  setDraft: (name: string, value: string) => void;
  load: (drafts: Record<string, string>) => void;
};

function filterStore(): UseBoundStore<StoreApi<FilterState>> {
  return create<FilterState>()((set) => ({
    drafts: {},
    setDraft: (name, value) => set((s) => ({ drafts: { ...s.drafts, [name]: value } })),
    load: (drafts) => set({ drafts }),
  }));
}

// One small store per list page: the filter drafts typed but not yet applied.
const filterStores: Record<ResourcePath, UseBoundStore<StoreApi<FilterState>>> = {
  courses: filterStore(),
  students: filterStore(),
  enrolments: filterStore(),
};

export function ListPage({ def }: { def: ResourceDef }) {
  const { search } = useLocation();
  const useFilters = filterStores[def.path];
  const drafts = useFilters((s) => s.drafts);
  const setDraft = useFilters((s) => s.setDraft);
  const loadDrafts = useFilters((s) => s.load);

  const applied: Record<string, string> = {};
  for (const name of def.filters) {
    const value = search.get(name);
    if (value) applied[name] = value;
  }
  const pageParam = Number.parseInt(search.get("page") ?? "1", 10);
  const page = def.paginated && Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const appliedKey = JSON.stringify(applied);

  useEffect(() => {
    loadDrafts(JSON.parse(appliedKey) as Record<string, string>);
  }, [appliedKey, loadDrafts]);

  const list = useQuery({
    queryKey: [def.path, "list", applied, page],
    queryFn: async (): Promise<Page> => {
      const params = new URLSearchParams(applied);
      if (def.paginated) {
        params.set("limit", String(PAGE_SIZE));
        params.set("offset", String((page - 1) * PAGE_SIZE));
        const qs = params.toString();
        return api<Page>("GET", `/${def.path}?${qs}`);
      }
      const qs = params.toString();
      const rows = await api<Row[]>("GET", `/${def.path}${qs ? `?${qs}` : ""}`);
      return { items: rows, total: rows.length };
    },
  });
  const { lookups, loading } = useLookups(def);

  const go = (filters: Record<string, string>, toPage: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v.trim()) params.set(k, v.trim());
    if (def.paginated && toPage > 1) params.set("page", String(toPage));
    const qs = params.toString();
    navigate(`/${def.path}${qs ? `?${qs}` : ""}`);
  };

  const onApply = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    go(drafts, 1);
  };

  let body;
  if (list.isPending || loading) {
    body = <Busy label={`Loading ${def.title.toLowerCase()}`} />;
  } else if (list.isError) {
    body = (
      <Alert tone="error" data-testid={`${def.path}-alert`}>
        {errorMessage(list.error)}
      </Alert>
    );
  } else if (list.data.items.length === 0) {
    body = (
      <div data-testid={`${def.path}-empty`}>
        <EmptyState
          title={`No ${def.title.toLowerCase()} here`}
          description={
            Object.keys(applied).length > 0 || page > 1
              ? "Nothing matches these filters."
              : `Add the first ${def.singular} with New.`
          }
        />
      </div>
    );
  } else {
    const pageCount = Math.max(1, Math.ceil(list.data.total / PAGE_SIZE));
    body = (
      <>
        <RowsTable def={def} rows={list.data.items} lookups={lookups} />
        {def.paginated ? (
          <div data-testid={`${def.path}-pagination`}>
            <Pagination
              page={page}
              pageCount={pageCount}
              onPageChange={(p) => go(applied, p)}
            />
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div className="app-page">
      <PageHeader
        title={def.title}
        actions={
          <Button data-testid={`${def.path}-new`} onClick={() => navigate(`/${def.path}/new`)}>
            New
          </Button>
        }
      />
      {def.filters.length > 0 ? (
        <FilterBar
          label={`Filter ${def.title.toLowerCase()}`}
          onSubmit={onApply}
          actions={<Button type="submit">Apply</Button>}
        >
          {def.filters.map((name) => (
            <TextField
              key={name}
              id={`${def.path}-filter-${name}`}
              data-testid={`${def.path}-filter-${name}`}
              label={labelOf(name)}
              name={name}
              type="text"
              value={drafts[name] ?? ""}
              onChange={(e) => setDraft(name, e.target.value)}
            />
          ))}
        </FilterBar>
      ) : null}
      {body}
    </div>
  );
}
