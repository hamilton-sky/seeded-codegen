import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  Form,
  PageHeader,
  Skeleton,
  Table,
  TextField,
} from "panel-frame-ui";
import { createTodoSchema, replaceTodoSchema, type Todo } from "../../shared/todos.ts";
import { ApiError, errorMessage, todosApi } from "../api.ts";
import { Link, useRouter } from "../router.tsx";

const PATH = "todos";
const yesNo = (value: boolean) => (value ? "Yes" : "No");

function Loading() {
  return (
    <div aria-busy="true" className="app-stack">
      <Skeleton style={{ height: "1.5rem" }} />
      <Skeleton style={{ height: "1.5rem" }} />
      <Skeleton style={{ height: "1.5rem" }} />
    </div>
  );
}

function ErrorAlert({ message }: { message: string }) {
  return (
    <Alert tone="error" data-testid={`${PATH}-alert`}>
      {message}
    </Alert>
  );
}

type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

export function TodoListPage() {
  const { navigate } = useRouter();
  const [load, setLoad] = useState<Load<Todo[]>>({ state: "loading" });
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    todosApi
      .list()
      .then((data) => active && setLoad({ state: "ready", data }))
      .catch((error) => active && setLoad({ state: "error", message: errorMessage(error) }));
    return () => {
      active = false;
    };
  }, []);

  const rows = load.state === "ready" ? load.data : [];

  // panel-frame-ui's Table has no per-row props: tag each body row after render.
  useEffect(() => {
    const body = tableRef.current?.querySelector("tbody");
    if (!body) return;
    Array.from(body.rows).forEach((tr, index) => {
      const row = rows[index];
      if (row) tr.setAttribute("data-testid", `${PATH}-row-${row.id}`);
    });
  });

  return (
    <div className="app-stack">
      <PageHeader
        title="Todos"
        description="Everything you need to get done."
        actions={
          <Button data-testid={`${PATH}-new`} onClick={() => navigate(`/ui/${PATH}/new`)}>
            New
          </Button>
        }
      />
      {load.state === "loading" ? <Loading /> : null}
      {load.state === "error" ? <ErrorAlert message={load.message} /> : null}
      {load.state === "ready" && rows.length === 0 ? (
        <div data-testid={`${PATH}-empty`}>
          <EmptyState title="No todos yet" description="Add your first todo with the New button." />
        </div>
      ) : null}
      {load.state === "ready" && rows.length > 0 ? (
        <div ref={tableRef}>
          <Table<Todo>
            data-testid={`${PATH}-table`}
            caption="Todos"
            hideCaption
            rows={rows}
            rowKey={(row) => row.id}
            columns={[
              {
                key: "title",
                header: "Title",
                cell: (row) => (
                  <Link className="app-link" href={`/ui/${PATH}/${row.id}`}>
                    {row.title}
                  </Link>
                ),
              },
              { key: "completed", header: "Completed", cell: (row) => yesNo(row.completed) },
            ]}
          />
        </div>
      ) : null}
    </div>
  );
}

export function TodoDetailPage({ id }: { id: string }) {
  const { navigate } = useRouter();
  const [load, setLoad] = useState<Load<Todo>>({ state: "loading" });
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLoad({ state: "loading" });
    todosApi
      .get(id)
      .then((data) => active && setLoad({ state: "ready", data }))
      .catch((error) => active && setLoad({ state: "error", message: errorMessage(error) }));
    return () => {
      active = false;
    };
  }, [id]);

  // ConfirmDialog's confirm button takes no props: tag it after render.
  useEffect(() => {
    const buttons = dialogRef.current?.querySelectorAll(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    if (confirm) confirm.setAttribute("data-testid", `${PATH}-confirm-delete`);
  });

  async function remove() {
    setDeleting(true);
    try {
      await todosApi.remove(id);
      setConfirmOpen(false);
      navigate(`/ui/${PATH}`);
    } catch (error) {
      setConfirmOpen(false);
      setAlert(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  if (load.state === "loading") return <Loading />;
  if (load.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Todo" />
        <ErrorAlert message={load.message} />
        <div>
          <Link className="app-link" href={`/ui/${PATH}`}>
            Back to todos
          </Link>
        </div>
      </div>
    );
  }

  const todo = load.data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={
          <Link className="app-link" href={`/ui/${PATH}`}>
            Todos
          </Link>
        }
        title={todo.title}
        actions={
          <div className="app-actions">
            <Button data-testid={`${PATH}-edit`} variant="secondary" onClick={() => navigate(`/ui/${PATH}/${todo.id}/edit`)}>
              Edit
            </Button>
            <Button data-testid={`${PATH}-delete`} variant="danger" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {alert ? <ErrorAlert message={alert} /> : null}
      <Card>
        <DescriptionList
          data-testid={`${PATH}-detail`}
          items={[
            { label: "Id", value: todo.id },
            { label: "Title", value: todo.title },
            { label: "Completed", value: yesNo(todo.completed) },
          ]}
        />
      </Card>
      <div ref={dialogRef}>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete this todo?"
          description="This can't be undone."
          confirmLabel="Delete"
          confirmDisabled={deleting}
          onConfirm={remove}
        />
      </div>
    </div>
  );
}

type FieldErrors = { title?: string; completed?: string };

function TodoForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: { title: string; completed: boolean };
  submitLabel: string;
  onSubmit: (values: { title: string; completed: boolean }) => Promise<void>;
}) {
  const [title, setTitle] = useState(initial.title);
  const [completed, setCompleted] = useState(initial.completed);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = { title, completed };
    const result = (submitLabel === "Create" ? createTodoSchema : replaceTodoSchema).safeParse(values);
    if (!result.success) {
      const errors: FieldErrors = {};
      const general: string[] = [];
      for (const issue of result.error.issues) {
        const key = issue.path[0];
        if ((key === "title" || key === "completed") && !errors[key]) errors[key] = issue.message;
        else if (key !== "title" && key !== "completed") general.push(issue.message);
      }
      setFieldErrors(errors);
      setFormError(general.length > 0 ? general.join("; ") : null);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setBusy(true);
    try {
      await onSubmit(values);
    } catch (error) {
      setFormError(error instanceof ApiError || error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  }

  return (
    <Card>
      <Form
        noValidate
        busy={busy}
        onSubmit={submit}
        error={formError ? <span data-testid={`${PATH}-form-error`}>{formError}</span> : null}
        actions={
          <Button type="submit" data-testid={`${PATH}-submit`} disabled={busy}>
            {submitLabel}
          </Button>
        }
      >
        <TextField
          id={`${PATH}-field-title`}
          data-testid={`${PATH}-field-title`}
          label="Title"
          type="text"
          name="title"
          value={title}
          error={fieldErrors.title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Checkbox
          id={`${PATH}-field-completed`}
          data-testid={`${PATH}-field-completed`}
          label="Completed"
          name="completed"
          checked={completed}
          error={fieldErrors.completed}
          onChange={(event) => setCompleted(event.target.checked)}
        />
      </Form>
    </Card>
  );
}

export function TodoNewPage() {
  const { navigate } = useRouter();
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={
          <Link className="app-link" href={`/ui/${PATH}`}>
            Todos
          </Link>
        }
        title="New todo"
      />
      <TodoForm
        initial={{ title: "", completed: false }}
        submitLabel="Create"
        onSubmit={async (values) => {
          const created = await todosApi.create(values);
          navigate(`/ui/${PATH}/${created.id}`);
        }}
      />
    </div>
  );
}

export function TodoEditPage({ id }: { id: string }) {
  const { navigate } = useRouter();
  const [load, setLoad] = useState<Load<Todo>>({ state: "loading" });

  useEffect(() => {
    let active = true;
    setLoad({ state: "loading" });
    todosApi
      .get(id)
      .then((data) => active && setLoad({ state: "ready", data }))
      .catch((error) => active && setLoad({ state: "error", message: errorMessage(error) }));
    return () => {
      active = false;
    };
  }, [id]);

  if (load.state === "loading") return <Loading />;
  if (load.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Edit todo" />
        <ErrorAlert message={load.message} />
      </div>
    );
  }

  const todo = load.data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={
          <Link className="app-link" href={`/ui/${PATH}/${todo.id}`}>
            {todo.title}
          </Link>
        }
        title="Edit todo"
      />
      <TodoForm
        initial={{ title: todo.title, completed: todo.completed }}
        submitLabel="Save"
        onSubmit={async (values) => {
          const saved = await todosApi.replace(todo.id, values);
          navigate(`/ui/${PATH}/${saved.id}`);
        }}
      />
    </div>
  );
}
