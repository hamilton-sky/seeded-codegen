import { useEffect, type FormEvent } from "react";
import { create } from "zustand";
import { motion } from "motion/react";
import { RowTable } from "../components/RowTable";
import { Alert, Button, Card, Input, Label, LinkButton, PageHeader, Select, Skeleton } from "../components/ui";
import { labelOf, navigate, useLocation } from "../lib/core";
import { useList } from "../lib/data";
import { filterParams, type ResourceSpec } from "../resources";

/** Filter drafts: what is typed in the filter form before Apply. */
interface FilterDraftState {
  drafts: Record<string, Record<string, string>>;
  set: (path: string, key: string, value: string) => void;
  load: (path: string, values: Record<string, string>) => void;
}

const useFilterDraft = create<FilterDraftState>((set) => ({
  drafts: {},
  set: (path, key, value) =>
    set((s) => ({ drafts: { ...s.drafts, [path]: { ...(s.drafts[path] ?? {}), [key]: value } } })),
  load: (path, values) => set((s) => ({ drafts: { ...s.drafts, [path]: values } })),
}));

export function ListPage({ spec }: { spec: ResourceSpec }) {
  const { search } = useLocation();
  const params = filterParams(spec);
  const applied = new URLSearchParams();
  for (const p of params) {
    const v = search.get(p);
    if (v !== null && v.trim() !== "") applied.set(p, v.trim());
  }
  const qs = applied.toString();
  const list = useList(spec.path, qs);

  const draft = useFilterDraft((s) => s.drafts[spec.path]) ?? {};
  const setDraft = useFilterDraft((s) => s.set);
  const loadDraft = useFilterDraft((s) => s.load);

  useEffect(() => {
    const values: Record<string, string> = {};
    for (const p of params) values[p] = new URLSearchParams(qs).get(p) ?? "";
    loadDraft(spec.path, values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.path, qs]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const p of params) {
      const v = (draft[p] ?? "").trim();
      if (v) next.set(p, v);
    }
    const s = next.toString();
    navigate(`/ui/${spec.path}${s ? `?${s}` : ""}`);
  };
  const clear = () => {
    const empty: Record<string, string> = {};
    for (const p of params) empty[p] = "";
    loadDraft(spec.path, empty);
    navigate(`/ui/${spec.path}`);
  };

  const control = (id: string, param: string, label: string) => (
    <div key={id} className="flex min-w-36 flex-1 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        data-testid={id}
        type="text"
        value={draft[param] ?? ""}
        onChange={(e) => setDraft(spec.path, param, e.target.value)}
      />
    </div>
  );

  const hasFilters = spec.filters.length > 0 || spec.search;
  const filtered = qs !== "";

  return (
    <div>
      <PageHeader
        title={spec.title}
        subtitle={spec.blurb}
        actions={
          <LinkButton href={`/ui/${spec.path}/new`} data-testid={`${spec.path}-new`}>
            New
          </LinkButton>
        }
      />

      {hasFilters ? (
        <Card className="mb-5 p-4">
          <form
            onSubmit={apply}
            role={spec.search ? "search" : undefined}
            className="flex flex-wrap items-end gap-3"
          >
            {spec.search ? (
              <div className="flex min-w-48 flex-[2] flex-col gap-1.5">
                <Label htmlFor={`${spec.path}-search`}>Search</Label>
                <Input
                  id={`${spec.path}-search`}
                  data-testid={`${spec.path}-search`}
                  type="search"
                  placeholder="A word in the name"
                  value={draft.q ?? ""}
                  onChange={(e) => setDraft(spec.path, "q", e.target.value)}
                />
              </div>
            ) : null}
            {spec.filters.map((f) => {
              const label = f.label ?? labelOf(f.field);
              const id = `${spec.path}-filter-${f.field}`;
              if (f.kind === "range") {
                return [
                  control(`${id}-min`, f.min!, `${label} from`),
                  control(`${id}-max`, f.max!, `${label} to`),
                ];
              }
              if (f.kind === "bool") {
                return (
                  <div key={id} className="flex min-w-32 flex-1 flex-col gap-1.5">
                    <Label htmlFor={id}>{label}</Label>
                    <Select
                      id={id}
                      data-testid={id}
                      value={draft[f.param!] ?? ""}
                      onChange={(e) => setDraft(spec.path, f.param!, e.target.value)}
                    >
                      <option value="">Any</option>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </Select>
                  </div>
                );
              }
              return control(id, f.param!, label);
            })}
            <div className="flex gap-2">
              <Button type="submit">Apply</Button>
              <Button variant="outline" data-testid={`${spec.path}-clear-filters`} onClick={clear}>
                Clear
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {list.isPending ? (
        <Skeleton rows={5} />
      ) : list.isError ? (
        <Alert data-testid={`${spec.path}-alert`}>{list.error.message}</Alert>
      ) : list.data.length === 0 ? (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
          <Card data-testid={`${spec.path}-empty`} className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="font-serif text-lg">
              {filtered ? `No ${spec.title.toLowerCase()} match these filters.` : `No ${spec.title.toLowerCase()} yet.`}
            </p>
            {filtered ? (
              <Button variant="outline" onClick={clear}>
                Clear the filters
              </Button>
            ) : (
              <LinkButton variant="outline" href={`/ui/${spec.path}/new`}>
                Add the first {spec.singular}
              </LinkButton>
            )}
          </Card>
        </motion.div>
      ) : (
        <>
          <RowTable spec={spec} rows={list.data} />
          <p className="mt-2 text-xs text-muted">
            {list.data.length} {list.data.length === 1 ? spec.singular : spec.title.toLowerCase()}
            {spec.path === "dishes" ? " · rows tinted red are below the 65% floor" : ""}
          </p>
        </>
      )}
    </div>
  );
}
