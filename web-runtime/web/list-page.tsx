// /ui/<p>: a resource's rows in a Table, with its FilterBar and Pagination when the spec has them; loading, empty
// and error states. The rows come from the shared query cache (queries.tsx); the filters, their draft and the
// ticked rows from the resource's UI store, so they are still there after a visit to another page. When the spec
// lets rows be deleted, ticked rows can be deleted together after a ConfirmDialog.
// Copied as is into every --ui app (src/web/runtime/list-page.tsx).
import { useState, type FormEvent } from "react";
import { Button, ConfirmDialog, EmptyState, FilterBar, PageHeader, Pagination, SelectField, TextField } from "../ui/index.tsx";
import { errorText } from "./api.ts";
import { boardable, deleteManyCopy, type ResourceConfig } from "./config.ts";
import { useCsv } from "./csv-actions.tsx";
import { DataTable } from "./data-table.tsx";
import { navigate, useLocation } from "./navigation.tsx";
import { usePageState, useList, useRemove } from "./queries.tsx";
import { pageParam, routeUrl, withParams } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";
import { selectedAmong } from "./store.ts";
import { toast, toastCopy } from "./toast-store.ts";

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
  const remove = useRemove(resource);
  const [confirming, setConfirming] = useState(false);
  // Set in the handler itself, so Delete selected is disabled before the click returns (see detail-page.tsx).
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = state.status === "ok" ? state.data : [];
  const selected = selectedAmong(ticked, rows);
  const copy = deleteManyCopy(resource, rows.filter((r) => selected.includes(r.id)));
  const newButton = (
    <Button data-testid={`${p}-new`} onClick={() => navigate(routeUrl({ page: "new", path: p }))}>
      New
    </Button>
  );
  // A resource with a state machine can also be seen as a board.
  const boardButton = boardable(resource) ? (
    <Button data-testid={`${p}-view-board`} onClick={() => navigate(withParams(pathname, search, { view: "board", open: null, mode: null }))} variant="secondary">
      Board
    </Button>
  ) : null;
  const deleteSelected =
    resource.delete && selected.length > 0 ? (
      <Button data-testid={`${p}-delete-selected`} disabled={busy} onClick={() => setConfirming(true)} variant="danger">
        {`Delete ${selected.length} selected`}
      </Button>
    ) : null;
  const empty = state.status === "ok" && rows.length === 0;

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
        const set = (value: string) => store.setFilterDraft(name, value);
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
          empty && !resource.csv?.import ? undefined : (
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
          <EmptyState action={newButton} title="No records yet" />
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
