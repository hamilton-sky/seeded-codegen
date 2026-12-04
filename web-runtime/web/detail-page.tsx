// /ui/<p>/<id>: the row in a DescriptionList (with its id), the tables of its nestedList children, one form per
// counter, a button per custom action and per transition (enabled only in its from-states), and Edit and Delete when
// the spec has them. Delete asks in a ConfirmDialog; a refusal shows as an Alert. The row and its nested lists come
// from the shared query cache (queries.tsx).
// Copied as is into every --ui app (src/web/runtime/detail-page.tsx).
import { useState } from "react";
import { Button, ConfirmDialog, DescriptionList, InlineForm, PageHeader, TextField } from "../ui/index.tsx";
import { errorText } from "./api.ts";
import { deleteCopy, displayOf, homeUrl, type ActionConfig, type CounterConfig, type ResourceConfig, type Row } from "./config.ts";
import { DataTable, FieldValue } from "./data-table.tsx";
import { coerce } from "./form.ts";
import { navigate } from "./navigation.tsx";
import { useChildCounts, useChildren, useRefOptions, useRemove, useRow, useRowAction } from "./queries.tsx";
import { routeUrl } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";

/** The rows of a nestedList child that refer to this row, in the child's table without the ref column. */
function NestedTable({ parent, id, child, field, resources }: { parent: ResourceConfig; id: string; child: ResourceConfig; field: string; resources: ResourceConfig[] }) {
  const rows = useChildren(parent, id, child);
  if (rows.status === "error") return <ErrorAlert message={errorText(rows.error)} path={child.path} />;
  if (rows.status === "loading") return <Loading path={child.path} />;
  return <DataTable caption={child.title} omit={field} resource={child} resources={resources} rows={rows.data} />;
}

/** A labelled number input and a button named after the counter's action. */
function Counter({ path, counter, busy, onApply }: { path: string; counter: CounterConfig; busy: boolean; onApply: (amount: unknown) => void }) {
  const [amount, setAmount] = useState("1");
  const id = `${path}-counter-${counter.action}`;
  return (
    <InlineForm
      actions={
        <Button data-testid={`${id}-button`} disabled={busy} onClick={() => onApply(coerce({ name: counter.input, label: counter.inputLabel, kind: "integer", required: true }, amount))} variant="secondary">
          {counter.label}
        </Button>
      }
    >
      <TextField data-testid={`${id}-input`} id={`${id}-input`} label={counter.inputLabel} onChange={(e) => setAmount(e.target.value)} step={1} type="number" value={amount} />
    </InlineForm>
  );
}

export function DetailPage({ resource, resources, id }: { resource: ResourceConfig; resources: ResourceConfig[]; id: string }) {
  const p = resource.path;
  const load = useRow(resource, id);
  const action = useRowAction(resource, id);
  const removal = useRemove(resource);
  // Busy and the error are set in the click handler itself, so the button is disabled before the click returns
  // and enabled again only once the page shows the outcome (the stepper waits on exactly that).
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const refs = useRefOptions(resource, resources);
  const counts = useChildCounts(resource, id, load.status === "ok" ? load.data : undefined, resources);

  if (load.status !== "ok")
    return (
      <>
        <PageHeader title={resource.singular} />
        {load.status === "loading" ? <Loading path={p} /> : <ErrorAlert message={errorText(load.error)} path={p} />}
      </>
    );
  const row: Row = load.data;
  /** Runs one change to the row; the row it answers with replaces the shown one, a refusal shows in the Alert. */
  const act = async (change: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await change();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  const applyCounter = (counter: CounterConfig, amount: unknown) =>
    act(async () => {
      await action.mutateAsync({ action: counter.action, body: { [counter.input]: amount } });
    });
  const runAction = (a: ActionConfig) =>
    act(async () => {
      await action.mutateAsync({ action: a.name, body: {} });
    });
  const remove = () =>
    act(async () => {
      setConfirming(false);
      await removal.mutateAsync([id]);
      navigate(resource.list ? homeUrl(resource) : routeUrl({ page: "home" }));
    });

  const copy = deleteCopy(resource, row, counts);

  // The moves of the record (transitions and custom actions) are one group, Edit and Delete another, so a click meant
  // to move a record never lands on Delete. Each group is a labelled `role="group"`.
  const moves = (resource.actions ?? []).map((a) => (
    <Button
      data-testid={`${p}-action-${a.name}`}
      disabled={busy || (a.field !== undefined && a.from !== undefined && !a.from.includes(String(row[a.field])))}
      key={a.name}
      onClick={() => void runAction(a)}
      variant="secondary"
    >
      {a.label}
    </Button>
  ));
  const actions = (
    <>
      {moves.length ? (
        <div aria-label="Move this record" data-group="moves" role="group" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {moves}
        </div>
      ) : null}
      {resource.edit || resource.delete ? (
        <div aria-label="Change this record" data-group="changes" role="group" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {resource.edit ? (
            <Button data-testid={`${p}-edit`} onClick={() => navigate(routeUrl({ page: "edit", path: p, id }))} variant="secondary">
              Edit
            </Button>
          ) : null}
          {resource.delete ? (
            <Button data-testid={`${p}-delete`} disabled={busy} onClick={() => setConfirming(true)} variant="danger">
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );

  return (
    <>
      <PageHeader actions={actions} title={displayOf(resource, row)} />
      {error !== null ? <ErrorAlert message={error} path={p} /> : null}
      <DescriptionList
        data-testid={`${p}-detail`}
        items={[
          { label: "Id", value: row.id },
          ...resource.fields.map((f) => ({ label: f.label, value: <FieldValue field={f} refs={refs} resources={resources} row={row} /> })),
        ]}
      />
      {resource.counters.map((c) => (
        <Counter busy={busy} counter={c} key={c.action} onApply={(amount) => void applyCounter(c, amount)} path={p} />
      ))}
      {resource.nested.map(({ child, field }) => {
        const config = resources.find((r) => r.path === child);
        return config ? <NestedTable child={config} field={field} id={id} key={child} parent={resource} resources={resources} /> : null;
      })}
      {resource.delete ? (
        <ConfirmDialog
          confirmDisabled={busy}
          confirmLabel={copy.confirmLabel}
          confirmTestId={`${p}-confirm-delete`}
          description={copy.description}
          onConfirm={() => void remove()}
          onOpenChange={setConfirming}
          open={confirming}
          title={copy.title}
        />
      ) : null}
    </>
  );
}
