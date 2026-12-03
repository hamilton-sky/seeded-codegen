import { useEffect, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, EmptyState, FilterBar, PageHeader, Pagination, Skeleton, TextField } from "panel-frame-ui";
import { errorMessage, request, type Page } from "./api";
import { DataTable, useRefNames } from "./DataTable";
import { navigate, useLocation } from "./router";
import { labelFor, PAGE_SIZE, resources, type ResourcePath, type Row } from "./resources";
import { filterStore } from "./stores";

export function Loading() {
  return (
    <div aria-busy="true" className="app-stack">
      <Skeleton style={{ height: "2rem" }} />
      <Skeleton style={{ height: "2rem" }} />
      <Skeleton style={{ height: "2rem" }} />
    </div>
  );
}

export function ListPage({ path }: { path: ResourcePath }) {
  const def = resources[path];
  const { search } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied: Record<string, string> = {};
  for (const field of def.filters) {
    const value = search.get(field);
    if (value) applied[field] = value;
  }
  const appliedKey = JSON.stringify(applied);

  const useFilters = filterStore(path);
  const drafts = useFilters((s) => s.drafts);
  const setDraft = useFilters((s) => s.setDraft);
  const resetDrafts = useFilters((s) => s.resetDrafts);
  useEffect(() => {
    resetDrafts(JSON.parse(appliedKey) as Record<string, string>);
  }, [appliedKey, resetDrafts]);

  const list = useQuery({
    queryKey: ["list", path, applied, def.paginated ? page : 0],
    queryFn: async (): Promise<Page> => {
      const params = new URLSearchParams(applied);
      if (def.paginated) {
        params.set("limit", String(PAGE_SIZE));
        params.set("offset", String((page - 1) * PAGE_SIZE));
        return request<Page>("GET", `/${path}?${params.toString()}`);
      }
      const qs = params.toString();
      const rows = await request<Row[]>("GET", `/${path}${qs ? `?${qs}` : ""}`);
      return { items: rows, total: rows.length };
    },
  });
  const refs = useRefNames(def);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const field of def.filters) {
      const value = (drafts[field] ?? "").trim();
      if (value) params.set(field, value);
    }
    const qs = params.toString();
    navigate(`/ui/${path}${qs ? `?${qs}` : ""}`);
  }

  function goTo(next: number) {
    const params = new URLSearchParams(applied);
    params.set("page", String(next));
    navigate(`/ui/${path}?${params.toString()}`);
  }

  let body;
  if (list.isPending || (list.isSuccess && refs.loading)) {
    body = <Loading />;
  } else if (list.isError) {
    body = (
      <Alert tone="error" data-testid={`${path}-alert`}>
        {errorMessage(list.error)}
      </Alert>
    );
  } else if (list.data.items.length === 0) {
    body = (
      <div data-testid={`${path}-empty`}>
        <EmptyState
          title={`No ${def.title.toLowerCase()} yet`}
          description={Object.keys(applied).length ? "Nothing matches these filters." : undefined}
        />
      </div>
    );
  } else {
    body = <DataTable def={def} rows={list.data.items} name={refs.name} />;
  }

  const pageCount = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="app-stack">
      <PageHeader
        title={def.title}
        actions={
          <Button data-testid={`${path}-new`} onClick={() => navigate(`/ui/${path}/new`)}>
            New
          </Button>
        }
      />
      {def.filters.length ? (
        <FilterBar
          label={`Filter ${def.title.toLowerCase()}`}
          onSubmit={apply}
          actions={<Button type="submit">Apply</Button>}
        >
          {def.filters.map((field) => (
            <TextField
              key={field}
              id={`${path}-filter-${field}`}
              data-testid={`${path}-filter-${field}`}
              label={labelFor(field)}
              type="text"
              value={drafts[field] ?? ""}
              onChange={(e) => setDraft(field, e.target.value)}
            />
          ))}
        </FilterBar>
      ) : null}
      {body}
      {def.paginated && list.isSuccess ? (
        <div data-testid={`${path}-pagination`}>
          <Pagination page={page} pageCount={pageCount} onPageChange={goTo} />
        </div>
      ) : null}
    </div>
  );
}
