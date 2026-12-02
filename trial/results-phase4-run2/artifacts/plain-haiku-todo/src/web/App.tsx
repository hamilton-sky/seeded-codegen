import { TodoDetailPage } from "./pages/TodoDetailPage.tsx";
import { TodoFormPage } from "./pages/TodoFormPage.tsx";
import { TodoListPage } from "./pages/TodoListPage.tsx";
import { usePathname } from "./router.tsx";

// Routes under /ui/: the list, new, detail and edit pages of the todos resource.
export function App() {
  const path = usePathname();
  const segments = path.split("/").filter((segment) => segment !== "");
  const rest = segments[0] === "ui" ? segments.slice(1) : segments;
  const [resource, id, action] = rest;

  if (rest.length === 0 || (resource === "todos" && rest.length === 1)) {
    return <TodoListPage />;
  }
  if (resource === "todos" && id === "new" && rest.length === 2) {
    return <TodoFormPage mode="create" />;
  }
  if (resource === "todos" && id && rest.length === 2) {
    return <TodoDetailPage id={id} />;
  }
  if (resource === "todos" && id && action === "edit" && rest.length === 3) {
    return <TodoFormPage mode="edit" id={id} />;
  }
  return (
    <main className="page">
      <div role="alert" data-testid="todos-alert" className="alert">
        Page not found
      </div>
    </main>
  );
}
