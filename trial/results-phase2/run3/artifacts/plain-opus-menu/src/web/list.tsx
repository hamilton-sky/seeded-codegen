import { useEffect } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { fieldLabel, label, navigate, type FilterDef, type Resource } from "./lib";
import { RowsTable, useRows } from "./table";
import { Alert, Button, Card, Input, Label, LinkButton, Loading, PageHeader, Select } from "./ui";

interface FilterState {
  drafts: Record<string, string>;
  set: (key: string, value: string) => void;
  reset: (drafts: Record<string, string>) => void;
}

const filterStores = new Map<string, UseBoundStore<StoreApi<FilterState>>>();

function useFilterStore(path: string) {
  let store = filterStores.get(path);
  if (!store) {
    store = create<FilterState>((set) => ({
      drafts: {},
      set: (key, value) => set((s) => ({ drafts: { ...s.drafts, [key]: value } })),
      reset: (drafts) => set({ drafts }),
    }));
    filterStores.set(path, store);
  }
  return store();
}

function paramKeys(res: Resource): string[] {
  const keys: string[] = [];
  for (const f of res.filters) {
    if (f.kind === "range") keys.push(f.minParam ?? `${f.field}.gte`, f.maxParam ?? `${f.field}.lte`);
    else keys.push(f.param ?? f.field);
  }
  if (res.search) keys.push("q");
  return keys;
}

export function ListPage({ res, search }: { res: Resource; search: string }) {
  const keys = paramKeys(res);
  const params = new URLSearchParams(search);
  const apiParams = new URLSearchParams();
  for (const k of keys) {
    const v = params.get(k);
    if (v) apiParams.set(k, v);
  }
  const qs = apiParams.toString();
  const rows = useRows(res.path, qs);
  const { drafts, set, reset } = useFilterStore(res.path);

  useEffect(() => {
    const fromUrl: Record<string, string> = {};
    new URLSearchParams(qs).forEach((v, k) => (fromUrl[k] = v));
    reset(fromUrl);
  }, [qs, reset]);

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const k of keys) if (drafts[k]?.trim()) next.set(k, drafts[k].trim());
    const s = next.toString();
    navigate(`/ui/${res.path}${s ? `?${s}` : ""}`);
  };
  const clear = () => {
    reset({});
    navigate(`/ui/${res.path}`);
  };

  const filtered = qs !== "";
  const hasForm = res.filters.length > 0 || res.search;
  const draft = (k: string) => drafts[k] ?? "";
  const id = (k: string) => `${res.path}-filter-${k}`;

  const textFilter = (f: FilterDef) => {
    const k = f.param ?? f.field;
    const field = res.fields.find((x) => x.name === f.field);
    return (
      <div key={k} className="flex flex-col gap-1.5">
        <Label htmlFor={id(f.field)}>{field ? fieldLabel(field) : label(f.field)}</Label>
        {f.kind === "bool" ? (
          <Select id={id(f.field)} data-testid={id(f.field)} value={draft(k)} onChange={(e) => set(k, e.target.value)}>
            <option value="">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </Select>
        ) : (
          <Input id={id(f.field)} data-testid={id(f.field)} type="text" value={draft(k)} onChange={(e) => set(k, e.target.value)} />
        )}
      </div>
    );
  };

  const rangeFilter = (f: FilterDef) => {
    const lo = f.minParam ?? `${f.field}.gte`;
    const hi = f.maxParam ?? `${f.field}.lte`;
    return (
      <div key={f.field} className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id(`${f.field}-min`)}>{label(f.field)} from</Label>
          <Input id={id(`${f.field}-min`)} data-testid={id(`${f.field}-min`)} type="text" inputMode="decimal" value={draft(lo)} onChange={(e) => set(lo, e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id(`${f.field}-max`)}>{label(f.field)} to</Label>
          <Input id={id(`${f.field}-max`)} data-testid={id(`${f.field}-max`)} type="text" inputMode="decimal" value={draft(hi)} onChange={(e) => set(hi, e.target.value)} />
        </div>
      </div>
    );
  };

  return (
    <div>
      <PageHeader title={res.title} blurb={res.blurb}>
        {res.filters.some((f) => f.field === "lowMargin") && (
          <LinkButton variant="outline" href={`/ui/${res.path}?lowMargin=true`}>
            Below the 65% floor
          </LinkButton>
        )}
        <LinkButton href={`/ui/${res.path}/new`} data-testid={`${res.path}-new`}>
          New
        </LinkButton>
      </PageHeader>

      {hasForm && (
        <Card className="mb-5 p-4">
          <form
            onSubmit={apply}
            role={res.search ? "search" : undefined}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end"
          >
            {res.search && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${res.path}-search`}>Search</Label>
                <Input
                  id={`${res.path}-search`}
                  data-testid={`${res.path}-search`}
                  type="search"
                  placeholder="A word in the name"
                  value={draft("q")}
                  onChange={(e) => set("q", e.target.value)}
                />
              </div>
            )}
            {res.filters.map((f) => (f.kind === "range" ? rangeFilter(f) : textFilter(f)))}
            <div className="flex gap-2">
              <Button type="submit">Apply</Button>
              <Button variant="outline" data-testid={`${res.path}-clear-filters`} onClick={clear}>
                Clear
              </Button>
            </div>
          </form>
        </Card>
      )}

      {rows.isPending ? (
        <Loading />
      ) : rows.isError ? (
        <Alert data-testid={`${res.path}-alert`}>{rows.error.message}</Alert>
      ) : rows.data.length === 0 ? (
        <Card data-testid={`${res.path}-empty`} className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <p className="font-serif text-lg">
            {filtered ? `No ${res.title.toLowerCase()} match these filters.` : `No ${res.title.toLowerCase()} yet.`}
          </p>
          {filtered ? (
            <Button variant="outline" onClick={clear}>
              Clear filters
            </Button>
          ) : (
            <p className="text-sm text-muted">Use New to add the first one.</p>
          )}
        </Card>
      ) : (
        <>
          <RowsTable res={res} rows={rows.data} />
          <p className="mt-2 text-xs text-muted">
            {rows.data.length} {rows.data.length === 1 ? res.singular : res.title.toLowerCase()}
            {res.path === "dishes" &&
              ` · ${rows.data.filter((r) => r.lowMargin === true).length} below the 65% floor (highlighted)`}
          </p>
        </>
      )}
    </div>
  );
}
