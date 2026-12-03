import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useEffect, useRef } from "react";
import { LoadingBlock, RowsTable, Value, useDisplayMap } from "../components/data";
import { Alert, Button, Card } from "../components/ui";
import { api, errorMessage, type Row } from "../lib/api";
import { navigate } from "../lib/router";
import { labelOf } from "../lib/utils";
import { RESOURCES, fieldLabel, type ChildDef, type ResourceDef } from "../resources";
import { useDetailStore } from "../stores";
import { PageHeader } from "./PageHeader";

function ChildTable({ parent, id, child }: { parent: ResourceDef; id: string; child: ChildDef }) {
  const def = RESOURCES[child.path];
  const query = useQuery({
    queryKey: [parent.path, id, child.path],
    queryFn: () => api<Row[]>("GET", `/${parent.path}/${id}/${child.path}`),
  });
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-sm font-semibold">{def.title}</h2>
        <span className="text-xs text-muted">{query.data ? query.data.length : ""}</span>
      </div>
      {query.isPending ? (
        <LoadingBlock lines={2} />
      ) : query.isError ? (
        <div className="p-3">
          <Alert>{errorMessage(query.error)}</Alert>
        </div>
      ) : (
        <>
          <RowsTable def={def} rows={query.data} hide={child.parentField} />
          {query.data.length === 0 && (
            <p className="px-3 py-4 text-center text-xs text-muted">No {def.title.toLowerCase()} yet.</p>
          )}
        </>
      )}
    </Card>
  );
}

function ConfirmDelete({
  def,
  open,
  pending,
  onCancel,
  onConfirm,
}: {
  def: ResourceDef;
  open: boolean;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-[22rem] rounded-lg border border-border bg-surface p-0 text-foreground shadow-panel"
    >
      <div className="space-y-3 p-4">
        <h2 className="text-sm font-semibold">Delete this {def.singular}?</h2>
        <p className="text-xs text-muted">This cannot be undone.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" data-testid={`${def.path}-confirm-delete`} disabled={pending} onClick={onConfirm}>
            Delete
          </Button>
        </div>
      </div>
    </dialog>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const confirming = useDetailStore((s) => s.confirming === `${def.path}:${id}`);
  const setConfirming = useDetailStore((s) => s.setConfirming);
  const refs = useDisplayMap(def);

  const query = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });

  const keepThisRow = (row: Row) => {
    qc.setQueryData([def.path, "one", id], row);
    void qc.invalidateQueries({
      predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === id),
    });
  };

  const action = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${def.path}/${id}/${name}`),
    onSuccess: keepThisRow,
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onMutate: () => {
      action.reset();
      setConfirming(null);
    },
    onSuccess: () => {
      qc.removeQueries({ queryKey: [def.path, "one", id] });
      void qc.invalidateQueries();
      navigate(`/${def.path}`);
    },
    onError: () => setConfirming(null),
  });

  useEffect(() => () => setConfirming(null), [setConfirming]);

  const row = query.data;
  const failure = action.error ?? remove.error;

  return (
    <div className="space-y-3">
      <PageHeader
        back={{ to: `/${def.path}`, label: def.title }}
        title={row ? String(row[def.display] ?? row.id) : labelOf(def.singular)}
        subtitle={row ? `${labelOf(def.singular)} · ${row.id}` : undefined}
        actions={
          row && (
            <>
              <Button variant="secondary" data-testid={`${def.path}-edit`} onClick={() => navigate(`/${def.path}/${id}/edit`)}>
                Edit
              </Button>
              <Button variant="destructive" data-testid={`${def.path}-delete`} onClick={() => setConfirming(`${def.path}:${id}`)}>
                Delete
              </Button>
            </>
          )
        }
      />

      {query.isPending ? (
        <Card>
          <LoadingBlock lines={6} />
        </Card>
      ) : query.isError ? (
        <Alert data-testid={`${def.path}-alert`}>{errorMessage(query.error)}</Alert>
      ) : row === undefined ? null : (
        <>
          <AnimatePresence>
            {failure && (
              <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <Alert data-testid={`${def.path}-alert`}>{errorMessage(failure)}</Alert>
              </motion.div>
            )}
          </AnimatePresence>

          {def.actions.length > 0 && (
            <Card className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="mr-1 text-xs font-medium text-muted">Actions</span>
              {def.actions.map((name) => (
                <Button
                  key={name}
                  size="sm"
                  variant={name === "cancel" || name === "refuse" ? "outline" : "secondary"}
                  data-testid={`${def.path}-action-${name}`}
                  disabled={action.isPending}
                  onClick={() => {
                    remove.reset();
                    action.mutate(name);
                  }}
                >
                  {labelOf(name)}
                </Button>
              ))}
            </Card>
          )}

          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <Card className="p-4">
              <dl
                data-testid={`${def.path}-detail`}
                className="grid grid-cols-[minmax(8rem,max-content)_1fr] gap-x-6 gap-y-2 text-[13px]"
              >
                <dt className="text-muted">Id</dt>
                <dd className="font-mono text-xs leading-5">{row.id}</dd>
                {def.fields.map((f) => (
                  <Fragment key={f.name}>
                    <dt className="text-muted">{fieldLabel(f)}</dt>
                    <dd className={f.kind === "number" ? "tabular-nums" : undefined}>
                      <Value field={f} row={row} refs={refs} />
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </Card>
          </motion.div>

          {def.children.map((child) => (
            <ChildTable key={child.path} parent={def} id={id} child={child} />
          ))}
        </>
      )}

      <ConfirmDelete
        def={def}
        open={confirming}
        pending={remove.isPending}
        onCancel={() => setConfirming(null)}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
