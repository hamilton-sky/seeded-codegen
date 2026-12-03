import { useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DescriptionList,
  PageHeader,
} from "panel-frame-ui";
import { api, errorMessage, queryClient, type Row } from "./api";
import { Busy, RowsTable, showValue } from "./components";
import { useLookups } from "./queries";
import { displayOf, labelOf, resources, type ResourceDef } from "./resources";
import { navigate } from "./router";
import { useRow } from "./queries";

function refreshAllBut(path: string, id: string) {
  void queryClient.invalidateQueries({
    predicate: (q) => !(q.queryKey[0] === path && q.queryKey[1] === "one" && q.queryKey[2] === id),
  });
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const row = useRow(def.path, id);
  const { lookups, loading } = useLookups(def);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const action = useMutation({
    mutationFn: (name: string) =>
      api<Row>("POST", `/${def.path}/${encodeURIComponent(id)}/${name}`),
    onMutate: () => setAlert(null),
    onSuccess: (updated) => {
      queryClient.setQueryData([def.path, "one", id], updated);
      refreshAllBut(def.path, id);
    },
    onError: (err) => setAlert(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${encodeURIComponent(id)}`),
    onMutate: () => setAlert(null),
    onSuccess: () => {
      setConfirmOpen(false);
      queryClient.removeQueries({ queryKey: [def.path, "one", id] });
      void queryClient.invalidateQueries();
      navigate(`/${def.path}`);
    },
    onError: (err) => {
      setConfirmOpen(false);
      setAlert(errorMessage(err));
    },
  });

  if (row.isPending || loading) return <Busy label={`Loading ${def.singular}`} />;
  if (row.isError) {
    return (
      <div className="app-page">
        <PageHeader title={def.title} />
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {errorMessage(row.error)}
        </Alert>
      </div>
    );
  }

  const data = row.data;
  const items = [
    { label: "Id", value: data.id },
    ...def.fields.map((f) => ({ label: labelOf(f.name), value: showValue(f, data, lookups) })),
  ];

  return (
    <div className="app-page">
      <PageHeader
        eyebrow={labelOf(def.singular)}
        title={def.display ? displayOf(def, data) : `${labelOf(def.singular)} ${data.id}`}
        actions={
          <div className="app-actions">
            {def.editable ? (
              <Button
                variant="secondary"
                data-testid={`${def.path}-edit`}
                onClick={() => navigate(`/${def.path}/${id}/edit`)}
              >
                Edit
              </Button>
            ) : null}
            <Button
              variant="danger"
              data-testid={`${def.path}-delete`}
              onClick={() => setConfirmOpen(true)}
            >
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
      <Card>
        <DescriptionList data-testid={`${def.path}-detail`} items={items} />
      </Card>
      {def.actions.length > 0 ? (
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
      {def.childRef ? <Children def={def} id={id} /> : null}
      <DeleteDialog
        path={def.path}
        open={confirmOpen}
        busy={remove.isPending}
        onOpenChange={setConfirmOpen}
        onConfirm={() => remove.mutate()}
        what={def.singular}
      />
    </div>
  );
}

function DeleteDialog({
  path,
  open,
  busy,
  onOpenChange,
  onConfirm,
  what,
}: {
  path: string;
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  what: string;
}) {
  const holder = useRef<HTMLSpanElement>(null);
  // Tag the confirm button after render, in case the props are not passed through.
  useLayoutEffect(() => {
    if (!open) return;
    const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog.pf-dialog");
    dialogs.forEach((d) => {
      const buttons = Array.from(d.querySelectorAll("button")).filter(
        (b) => b.textContent?.trim() === "Delete",
      );
      const last = buttons[buttons.length - 1];
      if (last) last.setAttribute("data-testid", `${path}-confirm-delete`);
    });
  });
  return (
    <span ref={holder}>
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={`Delete this ${what}?`}
        description="This cannot be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={busy}
        onConfirm={onConfirm}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
      />
    </span>
  );
}

function Children({ def, id }: { def: ResourceDef; id: string }) {
  const child = resources.enrolments;
  const skip = def.childRef;
  const list = useQuery({
    queryKey: ["enrolments", "child", def.path, id],
    queryFn: () => api<Row[]>("GET", `/${def.path}/${encodeURIComponent(id)}/enrolments`),
  });
  const { lookups, loading } = useLookups(child, skip);
  return (
    <section className="app-page">
      <h2 className="app-section-title">Sign-ups</h2>
      {list.isPending || loading ? (
        <Busy label="Loading sign-ups" />
      ) : list.isError ? (
        <Alert tone="error">{errorMessage(list.error)}</Alert>
      ) : (
        <RowsTable def={child} rows={list.data} lookups={lookups} skip={skip} />
      )}
    </section>
  );
}
