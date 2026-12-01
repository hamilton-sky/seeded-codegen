// /ui/<p>/<id>: the row in a DescriptionList (with its id), the tables of its nestedList children, one form per
// counter, a button per custom action, and Edit and Delete when the spec has them. Delete asks in a ConfirmDialog;
// a refusal shows as an Alert.
// Copied as is into every --ui app (src/web/runtime/detail-page.tsx).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, ConfirmDialog, DescriptionList, PageHeader, TextField } from "panel-frame-ui";
import { errorText } from "./api.ts";
import { displayOf, homeUrl, type ActionConfig, type CounterConfig, type ResourceConfig, type Row } from "./config.ts";
import { DataTable, FieldValue, useRefOptions } from "./data-table.tsx";
import { coerce } from "./form.ts";
import { navigate } from "./navigation.tsx";
import { routeUrl } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; row: Row };

/** The rows of a nestedList child that refer to this row, in the child's table without the ref column. */
function NestedTable({ parent, id, child, field, resources }: { parent: ResourceConfig; id: string; child: ResourceConfig; field: string; resources: ResourceConfig[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    parent.api.children(id, child.path).then(
      (found) => {
        if (live) setRows(found as Row[]);
      },
      (e: unknown) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [parent, id, child]);
  if (error !== null) return <ErrorAlert message={error} path={child.path} />;
  if (rows === null) return <Loading path={child.path} />;
  return <DataTable caption={child.title} omit={field} resource={child} resources={resources} rows={rows} />;
}

/** A labelled number input and a button named after the counter's action. */
function Counter({ path, counter, busy, onApply }: { path: string; counter: CounterConfig; busy: boolean; onApply: (amount: unknown) => void }) {
  const [amount, setAmount] = useState("1");
  const id = `${path}-counter-${counter.action}`;
  return (
    <div className="pf-filter-bar-form">
      <TextField data-testid={`${id}-input`} id={`${id}-input`} label={counter.inputLabel} onChange={(e) => setAmount(e.target.value)} step={1} type="number" value={amount} />
      <div className="pf-filter-bar-actions">
        <Button data-testid={`${id}-button`} disabled={busy} onClick={() => onApply(coerce({ name: counter.input, label: counter.inputLabel, kind: "integer", required: true }, amount))} variant="secondary">
          {counter.label}
        </Button>
      </div>
    </div>
  );
}

export function DetailPage({ resource, resources, id }: { resource: ResourceConfig; resources: ResourceConfig[]; id: string }) {
  const p = resource.path;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const refs = useRefOptions(resource, resources);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    resource.api.get(id).then(
      (row) => {
        if (live) setLoad({ status: "ok", row });
      },
      (e: unknown) => {
        if (live) setLoad({ status: "error", message: errorText(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [resource, id]);

  // ConfirmDialog's buttons take no props: its confirm button gets `<p>-confirm-delete` after render.
  useLayoutEffect(() => {
    dialog.current?.querySelector(".pf-dialog-actions > button:last-child")?.setAttribute("data-testid", `${p}-confirm-delete`);
  });

  if (load.status !== "ok")
    return (
      <>
        <PageHeader title={resource.singular} />
        {load.status === "loading" ? <Loading path={p} /> : <ErrorAlert message={load.message} path={p} />}
      </>
    );
  const { row } = load;

  /** Runs one change to the row; its error shows in the page's Alert. */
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
      const updated = await resource.api.counter(id, counter.action, { [counter.input]: amount });
      setLoad({ status: "ok", row: updated });
    });
  const runAction = (a: ActionConfig) =>
    act(async () => {
      const updated = await resource.api.counter(id, a.name, {});
      setLoad({ status: "ok", row: updated });
    });
  const remove = () =>
    act(async () => {
      setConfirming(false);
      await resource.api.remove(id);
      navigate(resource.list ? homeUrl(resource) : routeUrl({ page: "home" }));
    });

  const actions = (
    <>
      {(resource.actions ?? []).map((a) => (
        <Button data-testid={`${p}-action-${a.name}`} disabled={busy} key={a.name} onClick={() => void runAction(a)} variant="secondary">
          {a.label}
        </Button>
      ))}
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
    </>
  );

  return (
    <>
      <PageHeader actions={actions} title={`${resource.singular}: ${displayOf(resource, row)}`} />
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
        <div ref={dialog}>
          <ConfirmDialog
            confirmDisabled={busy}
            confirmLabel="Delete"
            description="This cannot be undone."
            onConfirm={() => void remove()}
            onOpenChange={setConfirming}
            open={confirming}
            title={`Delete this ${resource.singular.toLowerCase()}?`}
          />
        </div>
      ) : null}
    </>
  );
}
