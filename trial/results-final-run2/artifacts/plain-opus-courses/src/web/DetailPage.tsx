import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Badge, Button, ConfirmDialog, DescriptionList, PageHeader } from "panel-frame-ui";
import { errorMessage, request } from "./api";
import { DataTable, useRefNames } from "./DataTable";
import { Loading } from "./ListPage";
import { navigate } from "./router";
import { displayOf, labelFor, resources, type ResourcePath, type Row } from "./resources";

const CHILD_PARENT_FIELD: Partial<Record<ResourcePath, string>> = {
  courses: "courseId",
  students: "studentId",
};

function ChildSignUps({ parent, id }: { parent: ResourcePath; id: string }) {
  const def = resources.enrolments;
  const omit = CHILD_PARENT_FIELD[parent];
  const rows = useQuery({
    queryKey: ["children", parent, id],
    queryFn: () => request<Row[]>("GET", `/${parent}/${id}/enrolments`),
  });
  const refs = useRefNames(def);
  let body;
  if (rows.isPending || refs.loading) body = <Loading />;
  else if (rows.isError) body = <Alert tone="error">{errorMessage(rows.error)}</Alert>;
  else if (rows.data.length === 0) body = <p className="pf-empty-description">No sign-ups yet.</p>;
  else body = <DataTable def={def} rows={rows.data} name={refs.name} omit={omit} />;
  return (
    <section>
      <div className="app-row">
        <h2 className="app-section-title">Sign-ups</h2>
        {parent === "courses" || parent === "students" ? (
          <Button
            variant="secondary"
            onClick={() => navigate(`/ui/enrolments/new?${omit}=${encodeURIComponent(id)}`)}
          >
            Sign up
          </Button>
        ) : null}
      </div>
      {body}
    </section>
  );
}

export function DetailPage({ path, id }: { path: ResourcePath; id: string }) {
  const def = resources[path];
  const queryClient = useQueryClient();
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const dialogHost = useRef<HTMLDivElement>(null);

  const row = useQuery({
    queryKey: ["one", path, id],
    queryFn: () => request<Row>("GET", `/${path}/${id}`),
  });
  const refs = useRefNames(def);

  const refreshOthers = () =>
    queryClient.invalidateQueries({
      predicate: (q) => !(q.queryKey[0] === "one" && q.queryKey[1] === path && q.queryKey[2] === id),
    });

  const action = useMutation({
    mutationFn: (name: string) => request<Row>("POST", `/${path}/${id}/${name}`),
    onMutate: () => setAlert(null),
    onSuccess: async (updated) => {
      queryClient.setQueryData(["one", path, id], updated);
      await refreshOthers();
    },
    onError: (error) => setAlert(errorMessage(error)),
  });

  const remove = useMutation({
    mutationFn: () => request<void>("DELETE", `/${path}/${id}`),
    onMutate: () => setAlert(null),
    onSuccess: async () => {
      setConfirmOpen(false);
      queryClient.removeQueries({ queryKey: ["one", path, id] });
      await queryClient.invalidateQueries();
      navigate(`/ui/${path}`);
    },
    onError: (error) => {
      setConfirmOpen(false);
      setAlert(errorMessage(error));
    },
  });

  // Make sure the confirm button carries its test id even if the dialog renders it elsewhere.
  useEffect(() => {
    if (!confirmOpen) return;
    const dialogs = document.querySelectorAll("dialog[open]");
    dialogs.forEach((dialog) => {
      const buttons = Array.from(dialog.querySelectorAll("button")).filter(
        (b) => b.textContent?.trim() === "Delete",
      );
      const last = buttons[buttons.length - 1];
      if (last && !last.dataset.testid) last.dataset.testid = `${path}-confirm-delete`;
    });
  }, [confirmOpen, path]);

  if (row.isPending || (row.isSuccess && refs.loading)) return <Loading />;
  if (row.isError) {
    return (
      <div className="app-stack">
        <PageHeader title={def.singular} />
        <Alert tone="error" data-testid={`${path}-alert`}>
          {errorMessage(row.error)}
        </Alert>
        <div>
          <Button variant="secondary" onClick={() => navigate(`/ui/${path}`)}>
            Back to {def.title.toLowerCase()}
          </Button>
        </div>
      </div>
    );
  }

  const data = row.data;
  const status = typeof data.status === "string" ? data.status : null;
  const items = [
    { label: "Id", value: data.id },
    ...def.fields.map((f) => ({ label: labelFor(f.name), value: refs.name(f.name, data[f.name]) })),
  ];

  return (
    <div className="app-stack" ref={dialogHost}>
      <PageHeader
        eyebrow={def.singular}
        title={
          <span className="app-row">
            {displayOf(def, data)}
            {status ? (
              <Badge
                tone={
                  status === "open" || status === "enrolled"
                    ? "success"
                    : status === "waitlisted" || status === "closed"
                      ? "warning"
                      : "neutral"
                }
              >
                {status}
              </Badge>
            ) : null}
          </span>
        }
        actions={
          <>
            {def.editable ? (
              <Button
                variant="secondary"
                data-testid={`${path}-edit`}
                onClick={() => navigate(`/ui/${path}/${id}/edit`)}
              >
                Edit
              </Button>
            ) : null}
            <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </>
        }
      />
      {alert ? (
        <Alert tone="error" data-testid={`${path}-alert`}>
          {alert}
        </Alert>
      ) : null}
      <DescriptionList data-testid={`${path}-detail`} items={items} />
      {def.actions.length ? (
        <div className="app-row">
          {def.actions.map((a) => (
            <Button
              key={a.name}
              variant="secondary"
              data-testid={`${path}-action-${a.name}`}
              disabled={action.isPending}
              onClick={() => action.mutate(a.name)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
      {path === "courses" || path === "students" ? <ChildSignUps parent={path} id={id} /> : null}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete this ${def.singular.toLowerCase()}?`}
        description={
          path === "students" ? "Their sign-ups are removed too. This cannot be undone." : "This cannot be undone."
        }
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={remove.isPending}
        onConfirm={() => remove.mutate()}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
      />
    </div>
  );
}
