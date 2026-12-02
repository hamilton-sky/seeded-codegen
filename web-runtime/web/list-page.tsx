// /ui/<p>: a resource's rows in a Table, with its FilterBar and Pagination when the spec has them; loading, empty
// and error states. Copied as is into every --ui app (src/web/runtime/list-page.tsx).
import { useEffect, useState, type FormEvent } from "react";
import { Button, EmptyState, FilterBar, PageHeader, Pagination, SelectField, TextField } from "../ui/index.tsx";
import { errorText } from "./api.ts";
import type { ResourceConfig, Row } from "./config.ts";
import { DataTable } from "./data-table.tsx";
import { navigate, useLocation } from "./navigation.tsx";
import { pageParam, routeUrl } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; rows: Row[] };

export function ListPage({ resource, resources }: { resource: ResourceConfig; resources: ResourceConfig[] }) {
  const p = resource.path;
  const { search } = useLocation();
  const page = resource.paginate ? pageParam(search) : 1;
  /** The filters the list shows, and what the FilterBar's controls hold until Apply. */
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    resource.api.list(filters, page).then(
      (rows) => {
        if (live) setState({ status: "ok", rows });
      },
      (e: unknown) => {
        if (live) setState({ status: "error", message: errorText(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [resource, filters, page]);

  const newButton = (
    <Button data-testid={`${p}-new`} onClick={() => navigate(routeUrl({ page: "new", path: p }))}>
      New
    </Button>
  );
  const empty = state.status === "ok" && state.rows.length === 0;

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilters(draft);
    if (page !== 1) navigate(routeUrl({ page: "list", path: p }));
  };
  const filterBar = resource.filters.length ? (
    <FilterBar
      actions={
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      }
      label={`Filter ${resource.title.toLowerCase()}`}
      onSubmit={apply}
    >
      {resource.filters.map((name) => {
        const f = resource.fields.find((x) => x.name === name);
        if (!f) return null;
        const id = `${p}-filter-${name}`;
        const set = (value: string) => setDraft((d) => ({ ...d, [name]: value }));
        return f.kind === "boolean" ? (
          <SelectField aria-label={f.label} data-testid={id} id={id} key={name} label={f.label} onChange={(e) => set(e.target.value)} value={draft[name] ?? ""}>
            <option value="">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </SelectField>
        ) : (
          <TextField data-testid={id} id={id} key={name} label={f.label} onChange={(e) => set(e.target.value)} value={draft[name] ?? ""} />
        );
      })}
    </FilterBar>
  ) : null;

  const pagination =
    resource.paginate && state.status === "ok" && (state.rows.length > 0 || page > 1) ? (
      <div data-testid={`${p}-pagination`}>
        <Pagination
          hasNext={state.rows.length === resource.paginate.defaultLimit}
          label={`${resource.title} pages`}
          onPageChange={(n) => navigate(routeUrl({ page: "list", path: p }, n))}
          page={page}
        />
      </div>
    ) : null;

  return (
    <>
      <PageHeader actions={empty ? undefined : newButton} title={resource.title} />
      {filterBar}
      {state.status === "loading" ? <Loading path={p} /> : null}
      {state.status === "error" ? <ErrorAlert message={state.message} path={p} /> : null}
      {empty ? (
        <div data-testid={`${p}-empty`}>
          <EmptyState action={newButton} title="No records yet" />
        </div>
      ) : null}
      {state.status === "ok" && !empty ? <DataTable caption={resource.title} hideCaption resource={resource} resources={resources} rows={state.rows} /> : null}
      {pagination}
    </>
  );
}
