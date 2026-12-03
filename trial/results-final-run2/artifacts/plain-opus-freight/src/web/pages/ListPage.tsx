import { useQuery } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { create } from "zustand";
import { DataTable } from "../components/DataTable";
import { Alert, Button, Card, Input, Label, PageHeader, Select, Skeleton } from "../components/ui";
import { api, errorMessage, type Page, type Row } from "../lib/api";
import { keys, useRefMaps } from "../lib/queries";
import { fieldLabel, type ResourceDef, type ResourceKey } from "../lib/resources";
import { navigate, useLocation } from "../lib/router";

export const PAGE_SIZE = 15;

/** Filter drafts: what is typed in the filter boxes but not yet applied. */
interface FilterDraftState {
  drafts: Partial<Record<ResourceKey, Record<string, string>>>;
  set: (path: ResourceKey, name: string, value: string) => void;
  replace: (path: ResourceKey, values: Record<string, string>) => void;
}

const useFilterDrafts = create<FilterDraftState>((set) => ({
  drafts: {},
  set: (path, name, value) =>
    set((s) => ({ drafts: { ...s.drafts, [path]: { ...s.drafts[path], [name]: value } } })),
  replace: (path, values) => set((s) => ({ drafts: { ...s.drafts, [path]: values } })),
}));

export function ListPage({ res }: { res: ResourceDef }) {
  const { search } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);

  const applied: Record<string, string> = {};
  for (const f of res.filters) {
    const v = search.get(f.name);
    if (v) applied[f.name] = v;
  }
  const qs = new URLSearchParams(applied);
  if (res.paginated) {
    qs.set("limit", String(PAGE_SIZE));
    qs.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const qsText = qs.toString();

  const list = useQuery({
    queryKey: keys.list(res.path, qsText),
    queryFn: async (): Promise<Page> => {
      const url = `/${res.path}${qsText ? `?${qsText}` : ""}`;
      if (res.paginated) return api.get<Page>(url);
      const rows = await api.get<Row[]>(url);
      return { items: rows, total: rows.length };
    },
  });
  const refs = useRefMaps(res);

  const draft = useFilterDrafts((s) => s.drafts[res.path]);
  const setDraft = useFilterDrafts((s) => s.set);
  const replaceDraft = useFilterDrafts((s) => s.replace);
  const valueOf = (name: string) => draft?.[name] ?? applied[name] ?? "";

  const go = (params: Record<string, string>, toPage: number) => {
    const next = new URLSearchParams(params);
    if (toPage > 1) next.set("page", String(toPage));
    const text = next.toString();
    navigate(`/ui/${res.path}${text ? `?${text}` : ""}`);
  };

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const values: Record<string, string> = {};
    for (const f of res.filters) {
      const v = valueOf(f.name).trim();
      if (v) values[f.name] = v;
    }
    replaceDraft(res.path, values);
    go(values, 1);
  };

  const loading = list.isPending || refs.pending;
  const total = list.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <PageHeader
        title={res.title}
        sub={res.blurb}
        actions={
          <Button data-testid={`${res.path}-new`} onClick={() => navigate(`/ui/${res.path}/new`)}>
            <span aria-hidden>+</span>New
          </Button>
        }
      />

      {res.filters.length > 0 && (
        <form onSubmit={apply} className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-line bg-surface p-2.5">
          {res.filters.map((f) => {
            const id = `${res.path}-filter-${f.name}`;
            return (
              <div key={f.name} className="flex min-w-36 flex-1 flex-col gap-1 sm:max-w-56">
                <Label htmlFor={id}>{fieldLabel(res, f.name)}</Label>
                {f.kind === "boolean" ? (
                  <Select
                    id={id}
                    data-testid={id}
                    value={valueOf(f.name)}
                    onChange={(e) => setDraft(res.path, f.name, e.target.value)}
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
                    value={valueOf(f.name)}
                    onChange={(e) => setDraft(res.path, f.name, e.target.value)}
                  />
                )}
              </div>
            );
          })}
          <Button type="submit" variant="subtle">
            Apply
          </Button>
        </form>
      )}

      <Card>
        {loading ? (
          <Skeleton rows={6} />
        ) : list.isError ? (
          <div className="p-3">
            <Alert data-testid={`${res.path}-alert`}>{errorMessage(list.error)}</Alert>
          </div>
        ) : list.data.items.length === 0 ? (
          <div data-testid={`${res.path}-empty`} className="px-4 py-10 text-center text-muted">
            <p className="font-medium text-fg">No {res.title.toLowerCase()} {Object.keys(applied).length ? "match these filters" : "yet"}</p>
            <p className="mt-1 text-xs">Use New to add one.</p>
          </div>
        ) : (
          <DataTable res={res} rows={list.data.items} maps={refs.maps} />
        )}
        {res.paginated && !loading && !list.isError && (
          <div
            data-testid={`${res.path}-pagination`}
            className="flex items-center justify-between gap-2 border-t border-line px-3 py-2"
          >
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => go(applied, page - 1)}>
              Previous
            </Button>
            <div className="flex items-center gap-2 text-xs text-muted">
              <span className="pf-pagination-status font-medium text-fg">Page {page}</span>
              <span>
                of {lastPage} · {total} total
              </span>
            </div>
            <Button size="sm" variant="outline" disabled={page >= lastPage} onClick={() => go(applied, page + 1)}>
              Next
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
