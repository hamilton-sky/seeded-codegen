import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, messageOf } from "../lib/api";
import { useCatalog, useChildRows, useRow } from "../lib/data";
import {
  displayOf,
  fieldLabel,
  RESOURCES,
  valueText,
  type ResourceDef,
  type ResourceKey,
  type Row,
} from "../lib/resources";
import { Link, navigate } from "../lib/router";
import { Alert, Busy, Button, Card, PageTitle } from "../ui/kit";
import { RowsTable } from "./RowsTable";

export function DetailPage({ res, id }: { res: ResourceDef; id: string }) {
  const row = useRow(res, id);
  const catalog = useCatalog();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const path = res.path;

  const act = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${path}/${id}/${name}`),
    onSuccess: (updated) => {
      setError(null);
      queryClient.setQueryData([path, "one", id], updated);
      void queryClient.invalidateQueries();
    },
    onError: (failure) => setError(messageOf(failure)),
  });

  const remove = useMutation({
    mutationFn: () => api<null>("DELETE", `/${path}/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      navigate(`/ui/${path}`);
    },
    onError: (failure) => {
      setConfirming(false);
      setError(messageOf(failure));
    },
  });

  if (row.isError) {
    return <Alert data-testid={`${path}-alert`}>{messageOf(row.error)}</Alert>;
  }
  if (row.isPending || catalog.pending || !row.data) {
    return <Busy />;
  }
  const data: Row = row.data;

  return (
    <section>
      {error ? <Alert data-testid={`${path}-alert`}>{error}</Alert> : null}
      <PageTitle
        actions={
          <>
            <Button variant="outline" data-testid={`${path}-edit`} onClick={() => navigate(`/ui/${path}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      >
        {displayOf(res, data)}
      </PageTitle>

      <Card className="p-4">
        <dl data-testid={`${path}-detail`} className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted">Id</dt>
          <dd>{id}</dd>
          {res.fields.map((field) => (
            <FieldPair key={field.name} label={fieldLabel(field)} text={valueText(field, data, catalog.nameOf)} />
          ))}
        </dl>
      </Card>

      {res.actions.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {res.actions.map((action) => (
            <Button
              key={action.name}
              variant="outline"
              data-testid={`${path}-action-${action.name}`}
              disabled={act.isPending}
              onClick={() => act.mutate(action.name)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}

      {res.children.map((child) => (
        <ChildSection key={child.path} parent={res} id={id} childPath={child.path} title={child.title} refField={child.refField} addLabel={child.addLabel} nameOf={catalog.nameOf} />
      ))}

      {confirming ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <dialog open className="m-0 w-full max-w-sm rounded-lg border border-border bg-surface p-4 text-foreground shadow-lg">
            <h2 className="mb-1 text-base font-semibold">Delete this {res.singular}?</h2>
            <p className="mb-4 text-sm text-muted">This cannot be undone.</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button variant="danger" data-testid={`${path}-confirm-delete`} disabled={remove.isPending} onClick={() => remove.mutate()}>
                Delete
              </Button>
            </div>
          </dialog>
        </div>
      ) : null}
    </section>
  );
}

function FieldPair({ label, text }: { label: string; text: string }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd>{text}</dd>
    </>
  );
}

function ChildSection({
  parent,
  id,
  childPath,
  title,
  refField,
  addLabel,
  nameOf,
}: {
  parent: ResourceDef;
  id: string;
  childPath: ResourceKey;
  title: string;
  refField: string;
  addLabel: string | undefined;
  nameOf: (key: ResourceKey, id: string) => string;
}) {
  const rows = useChildRows(parent, id, childPath);
  const child = RESOURCES[childPath];
  const fields = child.fields.filter((field) => field.name !== refField);
  const items = rows.data ?? [];
  const addTo = `/ui/${childPath}/new?${refField}=${encodeURIComponent(id)}`;
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{title}</h2>
        {addLabel ? (
          <Link to={addTo} className="text-sm text-accent hover:underline">
            {addLabel}
          </Link>
        ) : null}
      </div>
      {rows.isError ? (
        <Alert data-testid={`${childPath}-alert`}>{messageOf(rows.error)}</Alert>
      ) : rows.isPending ? (
        <div aria-busy="true"><Busy /></div>
      ) : items.length === 0 ? (
        <Card className="p-4 text-center text-muted" data-testid={`${childPath}-empty`}>
          None yet.
        </Card>
      ) : (
        <RowsTable path={childPath} fields={fields} rows={items} nameOf={nameOf} />
      )}
    </section>
  );
}
