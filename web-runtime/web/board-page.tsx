// /ui/<p> as a status board: one column per state of the resource's state machine (its `values`, in order), a card per
// row, and each card's moves as buttons ("Move to Approved") that run the transition that leads there. Buttons are the
// way to move a card, so the board works from the keyboard and on a phone; nothing needs a drag. The rows are every row
// of the resource, from the shared cache, so a move shows at once and the column counts follow.
// Copied as is into every --ui app (src/web/runtime/board-page.tsx).
import { useState, type ReactNode } from "react";
import { Board, BoardCard, Button, PageHeader } from "../ui/index.tsx";
import { errorText } from "./api.ts";
import { displayOf, movesFrom, type ResourceConfig, type Row } from "./config.ts";
import { FieldValue } from "./data-table.tsx";
import { Link, navigate, useLocation } from "./navigation.tsx";
import { useAll, useMove, useRefOptions } from "./queries.tsx";
import { routeUrl, withParams } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";
import { toast, toastCopy } from "./toast-store.ts";

/** The short fields a card shows under its title: the first three that are neither the title, the state nor long text. */
function metaFields(resource: ResourceConfig) {
  const title = new Set(resource.display);
  return resource.fields.filter((f) => !title.has(f.name) && f.name !== resource.stateField && f.kind !== "textarea" && f.server !== "readOnly").slice(0, 3);
}

/** Where a card's title goes: the row's own page, or its sheet over this board. */
function cardHref(resource: ResourceConfig, row: Row, pathname: string, search: string): string {
  return resource.detail === "sheet" && resource.get ? withParams(pathname, search, { open: row.id, mode: null }) : routeUrl({ page: "detail", path: resource.path, id: row.id });
}

export function BoardPage({ resource, resources }: { resource: ResourceConfig; resources: ResourceConfig[] }) {
  const p = resource.path;
  const { pathname, search } = useLocation();
  const state = useAll(resource);
  const move = useMove(resource);
  const refs = useRefOptions(resource, resources);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const field = resource.fields.find((f) => f.name === resource.stateField);
  if (field === undefined) return <ErrorAlert message={`${resource.title} has no state machine to show as a board.`} path={p} />;

  const rows = state.status === "ok" ? state.data : [];
  const meta = metaFields(resource);
  const run = async (row: Row, action: string, to: string) => {
    setBusy(row.id);
    setError(null);
    try {
      await move.mutateAsync({ id: row.id, action });
      toast(toastCopy.moved(resource, row, to));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(null);
  };
  const card = (row: Row): ReactNode => {
    const title = displayOf(resource, row);
    const moves = movesFrom(resource, String(row[field.name]));
    return (
      <BoardCard
        actions={
          moves.length ? (
            <div aria-label={`Move ${title}`} role="group" style={{ display: "contents" }}>
              {moves.map((a) => (
                <Button aria-label={`Move “${title}” to ${a.to}`} data-testid={`${p}-move-${row.id}-${a.name}`} disabled={busy !== null} key={a.name} onClick={() => void run(row, a.name, a.to!)} variant="secondary">
                  {`Move to ${a.to}`}
                </Button>
              ))}
            </div>
          ) : undefined
        }
        data-testid={`${p}-card-${row.id}`}
        href={cardHref(resource, row, pathname, search)}
        key={row.id}
        LinkComponent={Link}
        meta={meta.map((f) => {
          const value = <FieldValue field={f} plain refs={refs} resources={resources} row={row} />;
          return row[f.name] === null || row[f.name] === undefined || row[f.name] === "" ? null : (
            <div key={f.name}>
              {f.label}: {value}
            </div>
          );
        })}
        title={title}
      />
    );
  };
  const columns = (field.options ?? []).map((value) => {
    const here = rows.filter((r) => r[field.name] === value);
    return { id: value, label: value, tone: field.tones?.[value] ?? ("neutral" as const), count: here.length, testId: `${p}-column-${value}`, children: here.map(card) };
  });
  const switchView = (
    <Button data-testid={`${p}-view-table`} icon="table" onClick={() => navigate(withParams(pathname, search, { view: "table", open: null, mode: null }))} variant="secondary">
      Table
    </Button>
  );
  const newButton = (
    <Button data-testid={`${p}-new`} icon="plus" onClick={() => navigate(routeUrl({ page: "new", path: p }))}>
      New
    </Button>
  );
  return (
    <>
      <PageHeader
        actions={
          <>
            {switchView}
            {newButton}
          </>
        }
        title={resource.title}
      />
      {error !== null ? <ErrorAlert message={error} path={p} /> : null}
      {state.status === "loading" ? <Loading path={p} /> : null}
      {state.status === "error" ? <ErrorAlert message={errorText(state.error)} path={p} /> : null}
      {state.status === "ok" ? <Board columns={columns} data-testid={`${p}-board`} label={`${resource.title} by ${field.label.toLowerCase()}`} /> : null}
    </>
  );
}
