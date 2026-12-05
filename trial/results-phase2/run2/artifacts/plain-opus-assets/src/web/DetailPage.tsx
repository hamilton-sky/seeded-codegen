import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, Button, ConfirmDialog, DescriptionList, EmptyState, PageHeader } from "panel-frame-ui";
import { api, queryClient } from "./api.ts";
import { Busy, DataTable, displayOf, errorMessage, formatValue, useRefs } from "./common.tsx";
import { Link, navigate } from "./router.tsx";
import { resourceOf, type ChildList, type ResourceDef, type Row } from "./resources.ts";

function ChildTable({ child, parentId }: { child: ChildList; parentId: string }) {
  const def = resourceOf(child.path)!;
  const url = child.url(parentId);
  const rows = useQuery({ queryKey: [child.path, "child", url], queryFn: () => api<Row[]>("GET", url) });
  const refs = useRefs(def, child.omit);
  return (
    <section>
      <h2 className="app-section-title">{child.title}</h2>
      {rows.isPending || refs.pending ? (
        <Busy lines={2} />
      ) : rows.isError ? (
        <Alert tone="error">{errorMessage(rows.error)}</Alert>
      ) : rows.data.length === 0 ? (
        <EmptyState title={`No ${child.title.toLowerCase()}`} />
      ) : (
        <DataTable def={def} rows={rows.data} omit={child.omit} name={refs.name} caption={child.title} />
      )}
    </section>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const row = useQuery({ queryKey: [def.path, "one", id], queryFn: () => api<Row>("GET", `/${def.path}/${id}`) });
  const refs = useRefs(def);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const action = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${def.path}/${id}/${name}`),
    onMutate: () => setAlert(null),
    onSuccess: async (saved) => {
      queryClient.setQueryData([def.path, "one", id], saved);
      await queryClient.invalidateQueries({ predicate: (q) => !(q.queryKey[1] === "one" && q.queryKey[2] === id) });
    },
    onError: (e) => setAlert(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onMutate: () => setAlert(null),
    onSuccess: () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: [def.path, "one", id] });
      navigate(`/${def.path}`);
      void queryClient.invalidateQueries();
    },
    onError: (e) => {
      setConfirming(false);
      setAlert(errorMessage(e));
    },
  });

  if (row.isPending || refs.pending) return <Busy />;
  if (row.isError) {
    return (
      <div className="app-stack">
        <PageHeader eyebrow={def.title} title={`${def.singular} not found`} />
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {errorMessage(row.error)}
        </Alert>
        <div>
          <Link to={`/${def.path}`}>Back to {def.title.toLowerCase()}</Link>
        </div>
      </div>
    );
  }
  const data = row.data;
  const items = [
    { label: "Id", value: data.id },
    ...def.fields.map((f) => ({
      label: f.label,
      value:
        f.name === "vendorUrl" && typeof data[f.name] === "string" ? (
          <a href={String(data[f.name])} target="_blank" rel="noreferrer">
            {String(data[f.name])}
          </a>
        ) : (
          formatValue(f, data[f.name], refs.name)
        ),
    })),
  ];

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to={`/${def.path}`}>{def.title}</Link>}
        title={displayOf(def.path, data, data.id)}
        actions={
          <div className="app-actions">
            {def.path === "licences" ? (
              <Button variant="secondary" onClick={() => navigate(`/licence-seats/new?licenceId=${data.id}`)}>
                Give a seat
              </Button>
            ) : null}
            {def.editable ? (
              <Button variant="secondary" data-testid={`${def.path}-edit`} onClick={() => navigate(`/${def.path}/${id}/edit`)}>
                Edit
              </Button>
            ) : null}
            <Button variant="danger" data-testid={`${def.path}-delete`} onClick={() => setConfirming(true)}>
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
      <DescriptionList data-testid={`${def.path}-detail`} items={items} />
      {def.actions ? (
        <div className="app-actions">
          {def.actions.map((a) => (
            <Button
              key={a.name}
              variant="secondary"
              data-testid={`${def.path}-action-${a.name}`}
              disabled={action.isPending}
              onClick={() => action.mutate(a.name)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
      {def.children?.map((c) => <ChildTable key={c.path} child={c} parentId={data.id} />)}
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
