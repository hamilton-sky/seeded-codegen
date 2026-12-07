// /ui/<p>: a resource's rows in a Table, with its FilterBar and Pagination when the spec has them; loading, empty
// and error states. The rows come from the shared query cache (queries.tsx); the filters, their draft and the
// ticked rows from the resource's UI store, so they are still there after a visit to another page. When the spec
// lets rows be deleted, ticked rows can be deleted together after a ConfirmDialog.
// Copied as is into every --ui app (src/web/runtime/list-page.tsx).
import { useState, type FormEvent } from "react";
import { Button, ConfirmDialog, EmptyState, FilterBar, MultiSelect, PageHeader, Pagination, SelectField, TextField } from "../ui/index.tsx";
import { errorText } from "./api.ts";
import { boardable, deleteManyCopy, type FieldConfig, type FilterMode, type ResourceConfig } from "./config.ts";
import { useCsv } from "./csv-actions.tsx";
import { DataTable } from "./data-table.tsx";
import { navigate, useLocation } from "./navigation.tsx";
import { usePageState, useList, useRefOptions, useRemove } from "./queries.tsx";
import { pageParam, routeUrl, withParams } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";
import { selectedAmong } from "./store.ts";
import { toast, toastCopy } from "./toast-store.ts";

/** The lines of a multi-valued filter's draft. */
const linesOf = (text: string | undefined): string[] => (text ?? "").split("\n").filter((x) => x !== "");

/** The text input a range's end is typed into: a date input for dates, else text (a number typed wrong is for the server to name). */
const endType = (range: FilterMode["range"]) => (range === "date" ? "date" : "text");

export function ListPage({ resource, resources }: { resource: ResourceConfig; resources: ResourceConfig[] }) {
  const p = resource.path;
  const { pathname, search } = useLocation();
  const page = resource.paginate ? pageParam(search) : 1;
  const filters = usePageState(resource, (s) => s.filters);
  const draft = usePageState(resource, (s) => s.filterDraft);
  const ticked = usePageState(resource, (s) => s.selected);
  const store = resource.store.getState();
  const state = useList(resource, filters, page);
  const csv = useCsv(resource, filters);
  const options = useRefOptions(resource, resources);
  const remove = useRemove(resource);
  const [confirming, setConfirming] = useState(false);
  // Set in the handler itself, so Delete selected is disabled before the click returns (see detail-page.tsx).
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = state.status === "ok" ? state.data : [];
  const selected = selectedAmong(ticked, rows);
  const copy = deleteManyCopy(resource, rows.filter((r) => selected.includes(r.id)));
  const newButton = (
    <Button data-testid={`${p}-new`} icon="plus" onClick={() => navigate(routeUrl({ page: "new", path: p }))}>
      New
    </Button>
  );
  // A resource with a state machine can also be seen as a board.
  const boardButton = boardable(resource) ? (
    <Button data-testid={`${p}-view-board`} icon="kanban" onClick={() => navigate(withParams(pathname, search, { view: "board", open: null, mode: null }))} variant="secondary">
      Board
    </Button>
  ) : null;
  const deleteSelected =
    resource.delete && selected.length > 0 ? (
      <Button data-testid={`${p}-delete-selected`} disabled={busy} icon="trash-2" onClick={() => setConfirming(true)} variant="danger">
        {`Delete ${selected.length} selected`}
      </Button>
    ) : null;
  const filtered = Object.values(filters).some((v) => v !== "");
  const empty = state.status === "ok" && rows.length === 0;
  // A list that is empty because of its filters still has records: the page says so, and Clear brings them back.
  const noRecords = empty && !filtered;

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    store.applyFilters();
    if (page !== 1) navigate(routeUrl({ page: "list", path: p }));
  };
  const removeSelected = async () => {
    setConfirming(false);
    setBusy(true);
    setError(null);
    try {
      await remove.mutateAsync(selected);
      toast(toastCopy.deletedMany(resource, selected.length));
      store.setSelected([]);
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  const searchable = resource.search === true;
  const sortable = resource.sortable ?? [];
  const nameOf = (name: string): string => resource.fields.find((x) => x.name === name)?.label ?? name;
  const choices = (f: FieldConfig): { value: string; label: string }[] =>
    f.kind === "select" ? (f.options ?? []).map((o) => ({ value: o, label: o })) : (options?.[f.name] ?? []).map((o) => ({ value: o.id, label: o.label }));
  const control = (name: string) => {
    const f = resource.fields.find((x) => x.name === name);
    if (!f) return null;
    const mode: FilterMode = resource.filterModes?.[name] ?? { match: "exact" };
    const id = `${p}-filter-${name}`;
    const set = (key: string, value: string) => store.setFilterDraft(key, value);
    if (f.user)
      return (
        <SelectField aria-label={f.label} data-testid={id} id={id} key={name} label={f.label} onChange={(e) => set(name, e.target.value)} value={draft[name] ?? ""}>
          <option value="">Anyone</option>
          <option value="me">Mine</option>
        </SelectField>
      );
    if (mode.match === "range") {
      const type = endType(mode.range);
      const inputMode = mode.range === "integer" ? "numeric" : mode.range === "number" ? "decimal" : undefined;
      return (
        <div className="ui-range" key={name} role="group" aria-label={f.label}>
          <TextField data-testid={`${id}-min`} id={`${id}-min`} inputMode={inputMode} label={`${f.label} from`} onChange={(e) => set(`${name}Min`, e.target.value)} type={type} value={draft[`${name}Min`] ?? ""} />
          <TextField data-testid={`${id}-max`} id={`${id}-max`} inputMode={inputMode} label={`${f.label} to`} onChange={(e) => set(`${name}Max`, e.target.value)} type={type} value={draft[`${name}Max`] ?? ""} />
        </div>
      );
    }
    if (mode.match === "contains")
      return <TextField data-testid={id} id={id} key={name} label={`${f.label} contains`} onChange={(e) => set(`${name}Contains`, e.target.value)} value={draft[`${name}Contains`] ?? ""} />;
    if (f.kind === "boolean")
      return (
        <SelectField aria-label={f.label} data-testid={id} id={id} key={name} label={f.label} onChange={(e) => set(name, e.target.value)} value={draft[name] ?? ""}>
          <option value="">Any</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </SelectField>
      );
    // A parent without a list has nothing to choose from: its filter takes the id typed, as a ref field does.
    if (f.kind === "select" || ((f.kind === "ref" || f.kind === "links") && resources.some((x) => x.path === f.ref && x.list))) {
      const list = choices(f);
      if (mode.match === "any")
        return (
          <MultiSelect aria-label={f.label} data-testid={id} id={id} key={name} label={f.label} onChange={(values) => set(name, values.join("\n"))} value={linesOf(draft[name])}>
            {list.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </MultiSelect>
        );
      return (
        <SelectField aria-label={f.label} data-testid={id} id={id} key={name} label={f.label} onChange={(e) => set(name, e.target.value)} value={draft[name] ?? ""}>
          <option value="">Any</option>
          {list.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
      );
    }
    return <TextField data-testid={id} id={id} key={name} label={f.label} onChange={(e) => set(name, e.target.value)} value={draft[name] ?? ""} />;
  };
  const filterBar =
    resource.filters.length || searchable || sortable.length || resource.archive ? (
      <FilterBar
        actions={
          <>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
            <Button data-testid={`${p}-clear-filters`} onClick={() => store.clearFilters()} variant="secondary">
              Clear
            </Button>
          </>
        }
        label={`Filter ${resource.title.toLowerCase()}`}
        onSubmit={apply}
        search={searchable}
      >
        {searchable ? (
          <TextField data-testid={`${p}-search`} id={`${p}-search`} label="Search" onChange={(e) => store.setFilterDraft("q", e.target.value)} type="search" value={draft.q ?? ""} />
        ) : null}
        {resource.filters.map(control)}
        {resource.archive ? (
          <SelectField
            aria-label="Archived"
            data-testid={`${p}-filter-archived`}
            id={`${p}-filter-archived`}
            label="Archived"
            onChange={(e) => store.setFilterDraft("archived", e.target.value)}
            value={draft.archived ?? ""}
          >
            <option value="">Hide archived</option>
            <option value="true">Only archived</option>
            <option value="all">Show all</option>
          </SelectField>
        ) : null}
        {sortable.length ? (
          <SelectField aria-label="Sort by" data-testid={`${p}-sort`} id={`${p}-sort`} label="Sort by" onChange={(e) => store.setFilterDraft("sort", e.target.value)} value={draft.sort ?? ""}>
            <option value="">Default order</option>
            {sortable.flatMap((name) => [
              <option key={name} value={name}>{`${nameOf(name)} ascending`}</option>,
              <option key={`-${name}`} value={`-${name}`}>{`${nameOf(name)} descending`}</option>,
            ])}
          </SelectField>
        ) : null}
      </FilterBar>
    ) : null;

  const pagination =
    resource.paginate && state.status === "ok" && (rows.length > 0 || page > 1) ? (
      <div data-testid={`${p}-pagination`}>
        <Pagination
          hasNext={rows.length === resource.paginate.defaultLimit}
          label={`${resource.title} pages`}
          onPageChange={(n) => navigate(routeUrl({ page: "list", path: p }, n))}
          page={page}
        />
      </div>
    ) : null;

  return (
    <>
      <PageHeader
        actions={
          noRecords ? undefined : (
            <>
              {csv.buttons}
              {empty ? null : deleteSelected}
              {boardButton}
              {empty ? null : newButton}
            </>
          )
        }
        title={resource.title}
      />
      {filterBar}
      {error !== null ? <ErrorAlert message={error} path={p} /> : null}
      {csv.notice}
      {state.status === "loading" ? <Loading path={p} /> : null}
      {state.status === "error" ? <ErrorAlert message={errorText(state.error)} path={p} /> : null}
      {empty ? (
        <div data-testid={`${p}-empty`}>
          {filtered ? (
            <EmptyState
              action={
                <Button data-testid={`${p}-empty-clear`} onClick={() => store.clearFilters()} variant="secondary">
                  Clear filters
                </Button>
              }
              icon="search-x"
              title={`No ${resource.title.toLowerCase()} match these filters`}
            />
          ) : (
            <EmptyState action={newButton} description={`Nothing has been added to ${resource.title.toLowerCase()} yet. Choose New to add the first one.`} icon={resource.icon ?? "inbox"} title="No records yet" />
          )}
        </div>
      ) : null}
      {state.status === "ok" && !empty ? (
        <DataTable
          caption={resource.title}
          hideCaption
          resource={resource}
          resources={resources}
          rows={rows}
          sheetLinks
          selection={resource.delete ? { selected, toggle: store.toggleSelected, set: store.setSelected } : undefined}
        />
      ) : null}
      {pagination}
      {resource.delete ? (
        <ConfirmDialog
          confirmDisabled={busy}
          confirmLabel={copy.confirmLabel}
          confirmTestId={`${p}-confirm-delete-selected`}
          description={copy.description}
          onConfirm={() => void removeSelected()}
          onOpenChange={setConfirming}
          open={confirming}
          title={copy.title}
        />
      ) : null}
    </>
  );
}
