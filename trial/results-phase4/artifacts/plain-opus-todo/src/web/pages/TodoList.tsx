import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, EmptyState, PageHeader, Skeleton, Table } from "panel-frame-ui";
import type { Todo } from "../../shared/todos.ts";
import { api, errorMessage } from "../api.ts";
import { Link, navigate } from "../router.tsx";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; todos: Todo[] };

export function TodoList() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let active = true;
    api
      .list()
      .then((todos) => active && setState({ status: "ready", todos }))
      .catch((error) => active && setState({ status: "error", message: errorMessage(error) }));
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Todos"
        actions={
          <Button data-testid="todos-new" onClick={() => navigate("/todos/new")}>
            New
          </Button>
        }
      />
      {state.status === "loading" && (
        <div aria-busy="true" aria-label="Loading todos">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </div>
      )}
      {state.status === "error" && (
        <Alert tone="error" data-testid="todos-alert" role="alert">
          {state.message}
        </Alert>
      )}
      {state.status === "ready" &&
        (state.todos.length === 0 ? (
          <div data-testid="todos-empty">
            <EmptyState title="No todos yet" description="Add your first todo to get started." />
          </div>
        ) : (
          <TodoTable todos={state.todos} />
        ))}
    </>
  );
}

export function TodoTable({ todos }: { todos: Todo[] }) {
  const ref = useRef<HTMLDivElement>(null);

  // panel-frame-ui's Table takes no row props, so tag each row after render.
  useLayoutEffect(() => {
    const rows = ref.current?.querySelectorAll<HTMLTableRowElement>("tbody > tr");
    rows?.forEach((row, index) => {
      const todo = todos[index];
      if (todo) row.dataset.testid = `todos-row-${todo.id}`;
    });
  }, [todos]);

  return (
    <div ref={ref} data-testid="todos-table">
      <Table<Todo>
        caption="Todos"
        hideCaption
        rows={todos}
        rowKey={(todo) => todo.id}
        columns={[
          {
            key: "title",
            header: "Title",
            cell: (todo) => <Link to={`/todos/${todo.id}`}>{todo.title}</Link>,
          },
          { key: "completed", header: "Completed", cell: (todo) => (todo.completed ? "Yes" : "No") },
        ]}
      />
    </div>
  );
}
