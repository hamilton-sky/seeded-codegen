import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, ConfirmDialog, DescriptionList, PageHeader, Skeleton } from "panel-frame-ui";
import type { Todo } from "../../shared/todos.ts";
import { api, errorMessage } from "../api.ts";
import { navigate } from "../router.tsx";

export function TodoDetail({ id }: { id: string }) {
  const [todo, setTodo] = useState<Todo | null>(null);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    api
      .get(id)
      .then((row) => active && setTodo(row))
      .catch((error) => active && setAlert(errorMessage(error)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  // ConfirmDialog's confirm button takes no props: tag it after render.
  useLayoutEffect(() => {
    const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    if (confirm) confirm.dataset.testid = "todos-confirm-delete";
  });

  async function remove() {
    setDeleting(true);
    try {
      await api.remove(id);
      setConfirmOpen(false);
      navigate("/todos");
    } catch (error) {
      setConfirmOpen(false);
      setAlert(errorMessage(error));
      setDeleting(false);
    }
  }

  return (
    <>
      <PageHeader
        title={todo ? todo.title : "Todo"}
        actions={
          todo ? (
            <>
              <Button data-testid="todos-edit" variant="secondary" onClick={() => navigate(`/todos/${id}/edit`)}>
                Edit
              </Button>
              <Button data-testid="todos-delete" variant="danger" onClick={() => setConfirmOpen(true)}>
                Delete
              </Button>
            </>
          ) : null
        }
      />
      {loading && (
        <div aria-busy="true" aria-label="Loading todo">
          <Skeleton />
          <Skeleton />
        </div>
      )}
      {alert && (
        <Alert tone="error" data-testid="todos-alert" role="alert">
          {alert}
        </Alert>
      )}
      {todo && (
        <DescriptionList
          data-testid="todos-detail"
          items={[
            { label: "Id", value: todo.id },
            { label: "Title", value: todo.title },
            { label: "Completed", value: todo.completed ? "Yes" : "No" },
          ]}
        />
      )}
      <div ref={dialogRef}>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete todo?"
          description="This cannot be undone."
          confirmLabel="Delete"
          confirmDisabled={deleting}
          onConfirm={remove}
        />
      </div>
    </>
  );
}
