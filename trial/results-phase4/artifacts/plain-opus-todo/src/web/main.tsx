import "panel-frame-ui/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { Link, useRoute } from "./router.tsx";
import { TodoList } from "./pages/TodoList.tsx";
import { TodoForm } from "./pages/TodoForm.tsx";
import { TodoDetail } from "./pages/TodoDetail.tsx";

function Page() {
  const route = useRoute();
  const parts = route.path.split("/").filter(Boolean);
  if (parts.length === 0 || (parts.length === 1 && parts[0] === "todos")) return <TodoList />;
  if (parts[0] === "todos" && parts.length === 2 && parts[1] === "new") return <TodoForm />;
  if (parts[0] === "todos" && parts.length === 2) return <TodoDetail key={parts[1]} id={parts[1]} />;
  if (parts[0] === "todos" && parts.length === 3 && parts[2] === "edit") return <TodoForm key={parts[1]} id={parts[1]} />;
  return <p>Page not found.</p>;
}

function App() {
  const route = useRoute();
  return (
    <DashboardShell
      brand={<span className="pf-brand">Todos</span>}
      navigation={
        <Link
          className="pf-sidebar-link"
          to="/todos"
          aria-current={route.path === "/" || route.path.startsWith("/todos") ? "page" : undefined}
        >
          Todos
        </Link>
      }
      toolbar={<ThemeControl />}
    >
      <Page />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
