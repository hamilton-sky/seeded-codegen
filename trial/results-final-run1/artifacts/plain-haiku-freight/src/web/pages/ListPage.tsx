import { useEffect, type FormEvent } from "react";
import { motion } from "motion/react";
import { PAGE_SIZE, useCatalog, useRows } from "../lib/data";
import { useDrafts } from "../lib/drafts";
import { fieldLabel, type ResourceDef } from "../lib/resources";
import { navigate, useLocation } from "../lib/router";
import { Alert, Busy, Button, Card, Input, PageTitle, Select } from "../ui/kit";
import { RowsTable } from "./RowsTable";
import { messageOf } from "../lib/api";

function filtersFrom(res: ResourceDef, params: URLSearchParams): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of res.fields) {
    if (field.filter) {
      values[field.name] = params.get(field.name) ?? "";
    }
  }
  return values;
}

function withParams(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function ListPage({ res }: { res: ResourceDef }) {
  const { params } = useLocation();
  const search = params.toString();
  const page = res.paginated ? Math.max(1, Number(params.get("page") ?? "1") || 1) : 1;
  const rows = useRows(res, params, page);
  const catalog = useCatalog();
  const setDrafts = useDrafts((state) => state.setDrafts);
  const setDraft = useDrafts((state) => state.setDraft);
  const stored = useDrafts((state) => state.drafts[res.path]);

  // Drafts follow the URL whenever it changes (Apply, paging, navigation).
  useEffect(() => {
    setDrafts(res.path, filtersFrom(res, new URLSearchParams(search)));
  }, [res, search, setDrafts]);

  const filters = stored ?? filtersFrom(res, params);
  const filterFields = res.fields.filter((field) => field.filter);
  const listFields = res.fields;
  const path = res.path;
  const items = rows.data?.items ?? [];
  const total = rows.data?.total ?? 0;
  const busy = rows.isFetching || catalog.pending;

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const field of filterFields) {
      const value = (filters[field.name] ?? "").trim();
      if (value !== "") {
        next.set(field.name, value);
      }
    }
    navigate(withParams(`/ui/${path}`, next));
  };

  const goToPage = (target: number) => {
    const next = new URLSearchParams(params);
    if (target <= 1) {
      next.delete("page");
    } else {
      next.set("page", String(target));
    }
    navigate(withParams(`/ui/${path}`, next));
  };

  let content;
  if (rows.isError) {
    content = <Alert data-testid={`${path}-alert`}>{messageOf(rows.error)}</Alert>;
  } else if (rows.isPending || catalog.pending) {
    content = <Busy />;
  } else if (items.length === 0) {
    content = (
      <Card className="p-6 text-center text-muted" data-testid={`${path}-empty`}>
        No {res.title.toLowerCase()} match.
      </Card>
    );
  } else {
    content = <RowsTable path={path} fields={listFields} rows={items} nameOf={catalog.nameOf} />;
  }

  return (
    <motion.section initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }}>
      <PageTitle
        actions={
          <Button data-testid={`${path}-new`} onClick={() => navigate(`/ui/${path}/new`)}>
            New
          </Button>
        }
      >
        {res.title}
      </PageTitle>

      {filterFields.length > 0 ? (
        <form onSubmit={applyFilters} className="mb-3 flex flex-wrap items-end gap-2">
          {filterFields.map((field) => {
            const id = `${path}-filter-${field.name}`;
            const value = filters[field.name] ?? "";
            return (
              <div key={field.name} className="w-44">
                <label htmlFor={id} className="mb-1 block text-xs text-muted">
                  {fieldLabel(field)}
                </label>
                {field.kind === "bool" ? (
                  <Select
                    id={id}
                    data-testid={id}
                    value={value}
                    onChange={(event) => setDraft(path, field.name, event.target.value)}
                  >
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
                    onChange={(event) => setDraft(path, field.name, event.target.value)}
                  />
                )}
              </div>
            );
          })}
          <Button type="submit">Apply</Button>
        </form>
      ) : null}

      <div aria-busy={busy ? "true" : undefined} className="min-h-12">
        {content}
      </div>

      {res.paginated && rows.isSuccess ? (
        <div data-testid={`${path}-pagination`} className="mt-3 flex items-center justify-end gap-2">
          <Button variant="outline" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
            Previous
          </Button>
          <span className="pf-pagination-status px-2 text-muted">Page {page}</span>
          <Button variant="outline" disabled={page * PAGE_SIZE >= total} onClick={() => goToPage(page + 1)}>
            Next
          </Button>
        </div>
      ) : null}
    </motion.section>
  );
}
