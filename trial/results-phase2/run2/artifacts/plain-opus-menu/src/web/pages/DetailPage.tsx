import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { CellValue, RowTable, fieldLabel, useRefNames } from "../components/RowTable";
import { Alert, Button, Card, LinkButton, PageHeader, Skeleton } from "../components/ui";
import { api, navigate, type Row } from "../lib/core";
import { keys, queryClient, refreshAll, useOne } from "../lib/data";
import { resourceOf, type ResourceSpec } from "../resources";

const DISH_ACTIONS = [
  { action: "publish", label: "Publish", hint: "Put it on the menu" },
  { action: "retire", label: "Retire", hint: "Take it off the menu for good" },
  { action: "rework", label: "Rework", hint: "Back to draft" },
];

export function DetailPage({ spec, id }: { spec: ResourceSpec; id: string }) {
  const one = useOne(spec.path, id);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const refs = useRefNames(spec);
  const empty = new Map<string, string>();

  useEffect(() => setAlert(null), [id]);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${spec.path}/${id}`),
    onSuccess: () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: keys.one(spec.path, id) });
      void refreshAll();
      navigate(`/ui/${spec.path}`);
    },
    onError: (err: Error) => {
      setConfirming(false);
      setAlert(err.message);
    },
  });

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${spec.path}/${id}/${action}`),
    onMutate: () => setAlert(null),
    onSuccess: (row) => {
      queryClient.setQueryData(keys.one(spec.path, id), row);
      void queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: (err: Error) => setAlert(err.message),
  });

  if (one.isPending) {
    return (
      <div>
        <PageHeader title={spec.title} />
        <Skeleton rows={5} />
      </div>
    );
  }
  if (one.isError) {
    return (
      <div>
        <PageHeader title={spec.title} />
        <Alert data-testid={`${spec.path}-alert`}>{one.error.message}</Alert>
        <LinkButton variant="outline" className="mt-4" href={`/ui/${spec.path}`}>
          Back to {spec.title.toLowerCase()}
        </LinkButton>
      </div>
    );
  }
  const row = one.data;
  const title = String(row.name ?? `${spec.singular.charAt(0).toUpperCase()}${spec.singular.slice(1)}`);

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
      <PageHeader
        title={title}
        subtitle={
          <a
            href={`/ui/${spec.path}`}
            onClick={(e) => {
              e.preventDefault();
              navigate(`/ui/${spec.path}`);
            }}
            className="hover:underline"
          >
            ← {spec.title}
          </a>
        }
        actions={
          <>
            <LinkButton variant="outline" href={`/ui/${spec.path}/${id}/edit`} data-testid={`${spec.path}-edit`}>
              Edit
            </LinkButton>
            <Button variant="danger" data-testid={`${spec.path}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />

      {alert ? (
        <Alert data-testid={`${spec.path}-alert`} className="mb-4">
          {alert}
        </Alert>
      ) : null}

      {spec.path === "dishes" && row.lowMargin === true ? (
        <Alert tone="warning" className="mb-4">
          The margin is below our 65% floor: this dish can not go on the menu as it stands.
        </Alert>
      ) : null}

      <Card className="p-6">
        <dl data-testid={`${spec.path}-detail`} className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-6 gap-y-3 text-sm">
          <dt className="text-muted">Id</dt>
          <dd className="font-mono text-xs break-all self-center">{row.id}</dd>
          {spec.fields.map((f) => [
            <dt key={`${f.name}-t`} className="text-muted">
              {fieldLabel(f)}
            </dt>,
            <dd key={`${f.name}-d`}>
              <CellValue field={f} row={row} names={f.ref ? (refs[f.ref] ?? empty) : empty} />
            </dd>,
          ])}
        </dl>
      </Card>

      {spec.path === "dishes" ? (
        <Card className="mt-5 p-5">
          <h2 className="mb-3 font-serif text-lg font-semibold">Menu status</h2>
          <div className="flex flex-wrap gap-2">
            {DISH_ACTIONS.map((a) => (
              <Button
                key={a.action}
                variant="outline"
                title={a.hint}
                data-testid={`${spec.path}-action-${a.action}`}
                disabled={act.isPending}
                onClick={() => act.mutate(a.action)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        </Card>
      ) : null}

      {spec.path === "dishes" ? <Recipe dishId={id} status={String(row.status)} /> : null}

      <ConfirmDelete
        open={confirming}
        testid={`${spec.path}-confirm-delete`}
        what={`${spec.singular} “${title}”`}
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </motion.div>
  );
}

function Recipe({ dishId, status }: { dishId: string; status: string }) {
  const lines = useQuery({
    queryKey: keys.children(dishId),
    queryFn: () => api<Row[]>("GET", `/dishes/${dishId}/dish-lines`),
  });
  const spec = resourceOf("dish-lines")!;
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="font-serif text-xl font-semibold">Recipe</h2>
        {status !== "on-menu" ? (
          <LinkButton size="sm" href={`/ui/dish-lines/new?dishId=${encodeURIComponent(dishId)}`}>
            Add a line
          </LinkButton>
        ) : (
          <span className="text-xs text-muted">On the menu: rework it to change the recipe.</span>
        )}
      </div>
      {lines.isPending ? (
        <Skeleton rows={2} />
      ) : lines.isError ? (
        <Alert>{lines.error.message}</Alert>
      ) : lines.data.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted">No recipe yet. A dish with no recipe can not go on the menu.</Card>
      ) : (
        <RowTable spec={spec} rows={lines.data} hide={["dishId"]} />
      )}
    </section>
  );
}

function ConfirmDelete({
  open,
  testid,
  what,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  testid: string;
  what: string;
  busy: boolean;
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
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border border-border bg-surface p-6 text-text shadow-paper"
    >
      <h2 className="font-serif text-lg font-semibold">Delete this {what}?</h2>
      <p className="mt-2 text-sm text-muted">This can not be undone.</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="danger" data-testid={testid} disabled={busy} onClick={onConfirm}>
          Delete
        </Button>
      </div>
    </dialog>
  );
}
