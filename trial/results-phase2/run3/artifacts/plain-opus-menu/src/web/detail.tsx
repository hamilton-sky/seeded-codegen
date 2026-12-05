import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  api,
  displayValue,
  fieldLabel,
  label,
  navigate,
  queryClient,
  resourceOf,
  type Resource,
  type Row,
} from "./lib";
import { RowsTable, Value } from "./table";
import { Alert, Button, Card, LinkButton, Loading, PageHeader } from "./ui";

const actionHelp: Record<string, string> = {
  publish: "Put it on the menu",
  retire: "Take it off the menu for good",
  rework: "Back to draft",
};

function ActionButton({
  res,
  id,
  action,
  onError,
}: {
  res: Resource;
  id: string;
  action: string;
  onError: (m: string | null) => void;
}) {
  const run = useMutation({
    mutationFn: () => api<Row>("POST", `/${res.path}/${id}/${action}`),
    onMutate: () => onError(null),
    onSuccess: async (row) => {
      queryClient.setQueryData(["detail", res.path, id], row);
      await queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === "detail" && q.queryKey[2] === id),
      });
    },
    onError: (e) => onError(e.message),
  });
  return (
    <Button
      variant={action === "publish" ? "default" : "outline"}
      data-testid={`${res.path}-action-${action}`}
      title={actionHelp[action]}
      disabled={run.isPending}
      onClick={() => run.mutate()}
    >
      {label(action)}
    </Button>
  );
}

function Children({ res, id }: { res: Resource; id: string }) {
  const child = res.child;
  const childRes = child ? resourceOf(child.path) : undefined;
  const rows = useQuery({
    queryKey: ["children", res.path, id],
    queryFn: () => api<Row[]>("GET", `/${res.path}/${id}/${child?.path}`),
    enabled: !!childRes,
  });
  if (!child || !childRes) return null;
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="font-serif text-xl">{child.title}</h2>
        <LinkButton
          variant="outline"
          size="sm"
          href={`/ui/${childRes.path}/new?${child.via}=${encodeURIComponent(id)}`}
        >
          Add a line
        </LinkButton>
      </div>
      {rows.isPending ? (
        <Loading rows={2} />
      ) : rows.isError ? (
        <Alert>{rows.error.message}</Alert>
      ) : rows.data.length === 0 ? (
        <Card className="px-6 py-8 text-center text-sm text-muted">
          No recipe yet: a dish needs at least one line before it goes on the menu.
        </Card>
      ) : (
        <RowsTable res={childRes} rows={rows.data} omit={[child.via]} />
      )}
    </section>
  );
}

export function DetailPage({ res, id }: { res: Resource; id: string }) {
  const row = useQuery({
    queryKey: ["detail", res.path, id],
    queryFn: () => api<Row>("GET", `/${res.path}/${id}`),
  });
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (confirming && !d.open) d.showModal();
    if (!confirming && d.open) d.close();
  }, [confirming]);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${res.path}/${id}`),
    onMutate: () => setError(null),
    onSuccess: async () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: ["detail", res.path, id] });
      await queryClient.invalidateQueries();
      navigate(`/ui/${res.path}`);
    },
    onError: (e) => {
      setConfirming(false);
      setError(e.message);
    },
  });

  if (row.isPending) return <Loading rows={5} />;
  if (row.isError)
    return (
      <div>
        <PageHeader title={res.title} />
        <Alert data-testid={`${res.path}-alert`}>{row.error.message}</Alert>
      </div>
    );

  const data = row.data;
  return (
    <div>
      <PageHeader title={displayValue(res, data)} blurb={`${label(res.singular)} · ${res.title}`}>
        {res.actions.map((a) => (
          <ActionButton key={a} res={res} id={id} action={a} onError={setError} />
        ))}
        <LinkButton variant="outline" href={`/ui/${res.path}/${id}/edit`} data-testid={`${res.path}-edit`}>
          Edit
        </LinkButton>
        <Button variant="destructive" data-testid={`${res.path}-delete`} onClick={() => setConfirming(true)}>
          Delete
        </Button>
      </PageHeader>

      {error && (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mb-4">
          <Alert data-testid={`${res.path}-alert`}>{error}</Alert>
        </motion.div>
      )}

      <Card className="p-6">
        <dl data-testid={`${res.path}-detail`} className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-6 gap-y-3 text-sm">
          <dt className="text-muted">Id</dt>
          <dd className="font-mono text-xs break-all self-center">{data.id}</dd>
          {res.fields.map((f) => (
            <FieldPair key={f.name} label={fieldLabel(f)}>
              <Value field={f} row={data} />
            </FieldPair>
          ))}
        </dl>
      </Card>

      <Children res={res} id={id} />

      <dialog
        ref={dialog}
        onClose={() => setConfirming(false)}
        className="m-auto w-[min(28rem,90vw)] rounded-xl border border-line bg-surface p-6 text-fg shadow-paper"
      >
        <h2 className="font-serif text-xl">Delete {displayValue(res, data)}?</h2>
        <p className="mt-2 text-sm text-muted">
          {res.child ? "Its recipe is deleted with it. " : ""}This can't be undone.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            data-testid={`${res.path}-confirm-delete`}
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete
          </Button>
        </div>
      </dialog>
    </div>
  );
}

function FieldPair({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </>
  );
}
