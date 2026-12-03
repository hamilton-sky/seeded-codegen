import { useQuery } from "@tanstack/react-query";
import { useEffect, type FormEvent } from "react";
import { Alert, Button, Card, Input, Label, NativeSelect } from "../components/ui";
import { LoadingBlock, RowsTable } from "../components/data";
import { api, errorMessage, qs, type Page, type Row } from "../lib/api";
import { navigate, useLocation } from "../lib/router";
import { PAGE_SIZE, fieldLabel, fieldOf, type ResourceDef } from "../resources";
import { useFilterStore } from "../stores";
import { PageHeader } from "./PageHeader";

export function ListPage({ def }: { def: ResourceDef }) {
  const { search } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied: Record<string, string> = {};
  for (const f of def.filters) {
    const v = search.get(f);
    if (v) applied[f] = v;
  }
  const appliedKey = JSON.stringify(applied);

  const draft = useFilterStore((s) => s.drafts[def.path]) ?? {};
  const setDraft = useFilterStore((s) => s.setDraft);
  const resetDraft = useFilterStore((s) => s.resetDraft);

  useEffect(() => {
    resetDraft(def.path, JSON.parse(appliedKey) as Record<string, string>);
  }, [def.path, appliedKey, resetDraft]);

  const query = useQuery({
    queryKey: [def.path, "list", appliedKey, def.paginated ? page : 0],
    queryFn: async (): Promise<Page> => {
      if (def.paginated) {
        return api<Page>(
          "GET",
          `/${def.path}${qs({ ...applied, limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) })}`,
        );
      }
      const rows = await api<Row[]>("GET", `/${def.path}${qs(applied)}`);
      return { items: rows, total: rows.length };
    },
  });

  const go = (filters: Record<string, string>, toPage: number) => {
    const params: Record<string, string | undefined> = { ...filters };
    if (def.paginated && toPage > 1) params.page = String(toPage);
    navigate(`/${def.path}${qs(params)}`);
  };

  const onApply = (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    for (const f of def.filters) {
      const v = (draft[f] ?? "").trim();
      if (v) next[f] = v;
    }
    go(next, 1);
  };

  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-3">
      <PageHeader
        title={def.title}
        subtitle={query.data ? `${query.data.total} total` : undefined}
        actions={
          <Button data-testid={`${def.path}-new`} onClick={() => navigate(`/${def.path}/new`)}>
            New
          </Button>
        }
      />

      {def.filters.length > 0 && (
        <Card className="p-3">
          <form onSubmit={onApply} className="flex flex-wrap items-end gap-3">
            {def.filters.map((name) => {
              const field = fieldOf(def, name);
              const id = `${def.path}-filter-${name}`;
              return (
                <div key={name} className="flex min-w-36 flex-col gap-1">
                  <Label htmlFor={id}>{fieldLabel(field)}</Label>
                  {field.kind === "boolean" ? (
                    <NativeSelect
                      id={id}
                      data-testid={id}
                      value={draft[name] ?? ""}
                      onChange={(e) => setDraft(def.path, name, e.target.value)}
                    >
                      <option value="">Any</option>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </NativeSelect>
                  ) : (
                    <Input
                      id={id}
                      data-testid={id}
                      value={draft[name] ?? ""}
                      onChange={(e) => setDraft(def.path, name, e.target.value)}
                    />
                  )}
                </div>
              );
            })}
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        {query.isPending ? (
          <LoadingBlock />
        ) : query.isError ? (
          <div className="p-3">
            <Alert data-testid={`${def.path}-alert`}>{errorMessage(query.error)}</Alert>
          </div>
        ) : query.data.items.length === 0 ? (
          <div data-testid={`${def.path}-empty`} className="px-4 py-10 text-center text-muted">
            No {def.title.toLowerCase()} {Object.keys(applied).length ? "match these filters" : "yet"}.
          </div>
        ) : (
          <>
            <RowsTable def={def} rows={query.data.items} />
            {def.paginated && (
              <div
                data-testid={`${def.path}-pagination`}
                className="flex items-center justify-between gap-2 border-t border-border px-3 py-2"
              >
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => go(applied, page - 1)}>
                  Previous
                </Button>
                <span className="pf-pagination-status text-xs text-muted">
                  Page {page} of {totalPages}
                </span>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => go(applied, page + 1)}>
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
