import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useRef, useState, type ReactNode } from "react";
import { CellValue, DataTable } from "../components/DataTable";
import { Alert, Button, Card, PageHeader, Skeleton } from "../components/ui";
import { api, errorMessage, type Row } from "../lib/api";
import { keys, queryClient, useRefMaps } from "../lib/queries";
import { displayOf, fieldLabel, humanize, resources, type ChildDef, type ResourceDef } from "../lib/resources";
import { Link, navigate } from "../lib/router";

function ChildTable({ child, parentId }: { child: ChildDef; parentId: string }) {
  const res = resources[child.path];
  const rows = useQuery({
    queryKey: keys.children(child.path, parentId),
    queryFn: () => api.get<Row[]>(child.url(parentId)),
  });
  const refs = useRefMaps(res, child.via);
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{res.title}</h2>
        {child.path === "packages" && (
          <Link href={`/ui/packages/new?shipmentId=${parentId}`} className="text-xs text-accent hover:underline">
            Add package
          </Link>
        )}
      </div>
      <Card>
        {rows.isPending || refs.pending ? (
          <Skeleton rows={2} />
        ) : rows.isError ? (
          <div className="p-3">
            <Alert>{errorMessage(rows.error)}</Alert>
          </div>
        ) : rows.data.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted">No {res.title.toLowerCase()} yet.</p>
        ) : (
          <DataTable res={res} rows={rows.data} maps={refs.maps} exclude={child.via} />
        )}
      </Card>
    </section>
  );
}

export function DetailPage({ res, id }: { res: ResourceDef; id: string }) {
  const row = useQuery({
    queryKey: keys.detail(res.path, id),
    queryFn: () => api.get<Row>(`/${res.path}/${id}`),
  });
  const refs = useRefMaps(res);
  const [alert, setAlert] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const act = useMutation({
    mutationFn: (action: string) => api.post<Row>(`/${res.path}/${id}/${action}`),
    onMutate: () => setAlert(null),
    onSuccess: (updated) => {
      queryClient.setQueryData(keys.detail(res.path, id), updated);
      void queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === res.path && q.queryKey[1] === "detail" && q.queryKey[2] === id),
      });
    },
    onError: (err) => setAlert(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api.del(`/${res.path}/${id}`),
    onMutate: () => setAlert(null),
    onSuccess: () => {
      dialog.current?.close();
      queryClient.removeQueries({ queryKey: keys.detail(res.path, id) });
      void queryClient.invalidateQueries();
      navigate(`/ui/${res.path}`);
    },
    onError: (err) => {
      dialog.current?.close();
      setAlert(errorMessage(err));
    },
  });

  if (row.isPending || refs.pending) {
    return (
      <Card>
        <Skeleton rows={5} />
      </Card>
    );
  }
  if (row.isError) {
    return (
      <div className="space-y-3">
        <PageHeader title={`${humanize(res.singular)} not found`} />
        <Alert data-testid={`${res.path}-alert`}>{errorMessage(row.error)}</Alert>
        <Link href={`/ui/${res.path}`} className="text-xs text-accent hover:underline">
          Back to {res.title.toLowerCase()}
        </Link>
      </div>
    );
  }
  const data = row.data;

  return (
    <div>
      <div className="mb-1 text-xs text-muted">
        <Link href={`/ui/${res.path}`} className="hover:text-fg">
          {res.title}
        </Link>
        <span className="mx-1">/</span>
        <span>{displayOf(res.path, data)}</span>
      </div>
      <PageHeader
        title={displayOf(res.path, data)}
        sub={`${humanize(res.singular)} details`}
        actions={
          <>
            <Button variant="outline" data-testid={`${res.path}-edit`} onClick={() => navigate(`/ui/${res.path}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid={`${res.path}-delete`} onClick={() => dialog.current?.showModal()}>
              Delete
            </Button>
          </>
        }
      />

      {alert && (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mb-3">
          <Alert data-testid={`${res.path}-alert`}>{alert}</Alert>
        </motion.div>
      )}

      {res.actions.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-2">
          <span className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Moves</span>
          {res.actions.map((a) => (
            <Button
              key={a}
              size="sm"
              variant="subtle"
              data-testid={`${res.path}-action-${a}`}
              disabled={act.isPending && act.variables === a}
              onClick={() => act.mutate(a)}
            >
              {humanize(a)}
            </Button>
          ))}
        </div>
      )}

      <Card className="p-4">
        <dl data-testid={`${res.path}-detail`} className="grid grid-cols-[minmax(8rem,max-content)_1fr] gap-x-6 gap-y-2">
          <dt className="text-xs font-medium text-muted">Id</dt>
          <dd className="font-mono text-xs">{data.id}</dd>
          {res.fields.map((f) => (
            <FieldPair key={f.name} label={fieldLabel(res, f.name)}>
              <CellValue field={f} row={data} maps={refs.maps} />
            </FieldPair>
          ))}
        </dl>
      </Card>

      {res.children.map((c) => (
        <ChildTable key={c.path} child={c} parentId={id} />
      ))}

      <dialog
        ref={dialog}
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-0 text-fg shadow-panel"
      >
        <div className="p-4">
          <h2 className="text-sm font-semibold">Delete this {res.singular}?</h2>
          <p className="mt-1 text-xs text-muted">
            {displayOf(res.path, data)} will be removed. This cannot be undone.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => dialog.current?.close()}>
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
        </div>
      </dialog>
    </div>
  );
}

function FieldPair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}
