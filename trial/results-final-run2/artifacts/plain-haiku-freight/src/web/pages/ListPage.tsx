import { useEffect } from "react";
import type { FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { messageOf, request, type Row } from "../lib/api";
import { filterDrafts } from "../lib/filters";
import { navigate, useLocation } from "../lib/router";
import { useRefData } from "../lib/data";
import { ResultTable } from "../components/ResultTable";
import { Alert, Button, Input, Select, Skeleton } from "../components/ui";
import { columnsOf, fieldLabel, filterFields, PAGE_SIZE, type Resource } from "../resources";

interface Listing {
  items: Row[];
  total: number;
}

function parsePage(raw: string | null): number {
  const value = Number(raw ?? "1");
  return Number.isInteger(value) && value >= 1 ? value : 1;
}

function filtersFrom(resource: Resource, params: URLSearchParams): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of filterFields(resource)) {
    const value = params.get(field.name);
    if (value) values[field.name] = value;
  }
  return values;
}

async function loadListing(resource: Resource, params: URLSearchParams, page: number): Promise<Listing> {
  const query = new URLSearchParams(filtersFrom(resource, params));
  if (resource.paged) {
    query.set("limit", String(PAGE_SIZE));
    query.set("offset", String((page - 1) * PAGE_SIZE));
    const body = await request<{ items: Row[]; total: number }>("GET", `/${resource.path}?${query.toString()}`);
    return { items: body.items, total: body.total };
  }
  const rows = await request<Row[]>("GET", `/${resource.path}?${query.toString()}`);
  return { items: rows, total: rows.length };
}

export function ListPage({ resource }: { resource: Resource }) {
  const location = useLocation();
  const search = location.search;
  const params = new URLSearchParams(search);
  const page = parsePage(params.get("page"));
  const filters = filterFields(resource);
  const draft = filterDrafts[resource.path];
  const values = draft((state) => state.values);
  const setValue = draft((state) => state.setValue);
  const refs = useRefData(resource);

  useEffect(() => {
    draft.getState().replace(filtersFrom(resource, new URLSearchParams(search)));
  }, [draft, resource, search]);

  const listing = useQuery({
    queryKey: [resource.path, "list", search],
    queryFn: () => loadListing(resource, new URLSearchParams(search), page),
  });

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = draft.getState().values;
    const query = new URLSearchParams();
    for (const field of filters) {
      const value = (current[field.name] ?? "").trim();
      if (value) query.set(field.name, value);
    }
    const qs = query.toString();
    navigate(`/ui/${resource.path}${qs ? `?${qs}` : ""}`);
  }

  function goToPage(target: number) {
    const query = new URLSearchParams(search);
    query.set("page", String(target));
    navigate(`/ui/${resource.path}?${query.toString()}`);
  }

  const data = listing.isError ? undefined : listing.data;
  const columns = columnsOf(resource);
  const hasNext = page * PAGE_SIZE < (data?.total ?? 0);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
      className="flex flex-col gap-4"
    >
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">{resource.plural}</h1>
        <Button data-testid={`${resource.path}-new`} onClick={() => navigate(`/ui/${resource.path}/new`)}>
          New
        </Button>
      </div>

      {filters.length > 0 && (
        <form
          onSubmit={apply}
          className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-3"
        >
          {filters.map((field) => {
            const id = `${resource.path}-filter-${field.name}`;
            const value = values[field.name] ?? "";
            return (
              <div key={field.name} className="flex min-w-40 flex-col gap-1">
                <label htmlFor={id} className="text-xs text-muted-foreground">
                  {fieldLabel(field)}
                </label>
                {field.filter === "boolean" ? (
                  <Select id={id} data-testid={id} value={value} onChange={(e) => setValue(field.name, e.target.value)}>
                    <option value="">Any</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </Select>
                ) : (
                  <Input
                    id={id}
                    data-testid={id}
                    type="text"
                    value={value}
                    onChange={(e) => setValue(field.name, e.target.value)}
                  />
                )}
              </div>
            );
          })}
          <Button type="submit">Apply</Button>
        </form>
      )}

      <div aria-busy={listing.isFetching ? true : undefined} className="flex flex-col gap-3">
        {listing.isError && <Alert testId={`${resource.path}-alert`}>{messageOf(listing.error)}</Alert>}
        {!listing.isError && !data && <Skeleton />}
        {data && data.items.length === 0 && (
          <div
            data-testid={`${resource.path}-empty`}
            className="rounded-lg border border-border bg-card p-6 text-center text-muted-foreground"
          >
            No {resource.plural.toLowerCase()} found.
          </div>
        )}
        {data && data.items.length > 0 && (
          <ResultTable
            resource={resource}
            columns={columns}
            rows={data.items}
            lookups={refs.lookups}
            testId={`${resource.path}-table`}
          />
        )}
        {data && resource.paged && (
          <nav data-testid={`${resource.path}-pagination`} className="flex items-center justify-end gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
              Previous
            </Button>
            <span className="pf-pagination-status px-2 text-sm text-muted-foreground">{`Page ${page}`}</span>
            <Button variant="outline" size="sm" disabled={!hasNext} onClick={() => goToPage(page + 1)}>
              Next
            </Button>
          </nav>
        )}
      </div>
    </motion.div>
  );
}
