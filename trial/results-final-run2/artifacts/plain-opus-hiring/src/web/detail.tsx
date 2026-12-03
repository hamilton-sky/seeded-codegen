import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, ConfirmDialog, DescriptionList, PageHeader } from "panel-frame-ui";
import { api, errorMessage } from "./api.ts";
import { refPaths, useLookups } from "./data.ts";
import { Busy, DataTable } from "./list.tsx";
import { Link, navigate } from "./router.tsx";
import {
  actionLabel,
  displayValue,
  fieldLabel,
  resource,
  showValue,
  type ChildDef,
  type ResourceDef,
  type Row,
} from "./resources.ts";

function ChildTable({ parent, child, id }: { parent: ResourceDef; child: ChildDef; id: string }) {
  const def = resource(child.path)!;
  const rows = useQuery({
    queryKey: [child.path, "children", parent.path, id],
    queryFn: () => api<Row[]>("GET", `/${parent.path}/${id}/${child.path}`),
  });
  const lookups = useLookups(refPaths(def, child.parentField));
  const addTo = `/${child.path}/new?${child.parentField}=${encodeURIComponent(id)}`;
  return (
    <Card className="app-stack">
      <div className="app-row" style={{ justifyContent: "space-between" }}>
        <h2 className="app-section-title">{def.title}</h2>
        <Link className="pf-button pf-button-secondary" to={addTo}>
          Add {def.singular.toLowerCase()}
        </Link>
      </div>
      {rows.isPending || !lookups.ready ? (
        <Busy />
      ) : rows.isError ? (
        <Alert tone="error">{errorMessage(rows.error)}</Alert>
      ) : rows.data.length === 0 ? (
        <p className="pf-page-description">None yet.</p>
      ) : (
        <DataTable def={def} rows={rows.data} lookups={lookups} omit={child.parentField} />
      )}
    </Card>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: [def.path, "detail", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });
  const lookups = useLookups(refPaths(def));
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${def.path}/${id}/${action}`),
    onMutate: () => setAlert(null),
    onSuccess: async (row) => {
      qc.setQueryData([def.path, "detail", id], row);
      await qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "detail" && q.queryKey[2] === id),
      });
    },
    onError: (err) => setAlert(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onMutate: () => setAlert(null),
    onSuccess: () => {
      setConfirming(false);
      qc.removeQueries({ queryKey: [def.path, "detail", id] });
      void qc.invalidateQueries();
      navigate(`/${def.path}`);
    },
    onError: (err) => {
      setConfirming(false);
      setAlert(errorMessage(err));
    },
  });

  if (detail.isPending || (detail.isSuccess && !lookups.ready)) return <Busy />;
  if (detail.isError) {
    return (
      <div className="app-stack">
        <PageHeader eyebrow={def.title} title={`${def.singular} not found`} />
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {errorMessage(detail.error)}
        </Alert>
        <div>
          <Link to={`/${def.path}`}>Back to {def.title.toLowerCase()}</Link>
        </div>
      </div>
    );
  }

  const row = detail.data;
  const items = [
    { label: "Id", value: row.id },
    ...def.fields.map((f) => {
      const v = row[f.name];
      let value: React.ReactNode = showValue(v);
      if (f.kind === "ref" && f.ref && typeof v === "string") {
        value = <Link to={`/${f.ref}/${v}`}>{lookups.name(f.ref, v)}</Link>;
      }
      return { label: fieldLabel(f), value };
    }),
  ];

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to={`/${def.path}`}>{def.title}</Link>}
        title={displayValue(def, row, row.id)}
        actions={
          <div className="app-row">
            <Button data-testid={`${def.path}-edit`} variant="secondary" onClick={() => navigate(`/${def.path}/${id}/edit`)}>
              Edit
            </Button>
            <Button data-testid={`${def.path}-delete`} variant="danger" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {alert ? (
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {alert}
        </Alert>
      ) : null}
      {def.actions.length ? (
        <div className="app-row" role="group" aria-label="Moves">
          {def.actions.map((action) => (
            <Button
              key={action}
              variant="secondary"
              data-testid={`${def.path}-action-${action}`}
              disabled={act.isPending && act.variables === action}
              onClick={() => act.mutate(action)}
            >
              {actionLabel(action)}
            </Button>
          ))}
        </div>
      ) : null}
      <Card>
        <DescriptionList data-testid={`${def.path}-detail`} items={items} />
      </Card>
      {def.children.map((child) => (
        <ChildTable key={child.path} parent={def} child={child} id={id} />
      ))}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete this ${def.singular.toLowerCase()}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={remove.isPending}
        onConfirm={() => remove.mutate()}
        confirmButtonProps={{ "data-testid": `${def.path}-confirm-delete` }}
      />
    </div>
  );
}
