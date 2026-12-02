import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Alert, DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { Link, RouterProvider, useRouter } from "./router.tsx";
import { TodoDetailPage, TodoEditPage, TodoListPage, TodoNewPage } from "./pages/todos.tsx";

function Routes() {
  const { location } = useRouter();
  const parts = location.pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);

  if (parts.length === 0) return <TodoListPage />;
  if (parts[0] === "todos") {
    if (parts.length === 1) return <TodoListPage />;
    if (parts.length === 2 && parts[1] === "new") return <TodoNewPage />;
    if (parts.length === 2) return <TodoDetailPage key={parts[1]} id={parts[1]!} />;
    if (parts.length === 3 && parts[2] === "edit") return <TodoEditPage key={parts[1]} id={parts[1]!} />;
  }
  return <Alert tone="error">Page not found</Alert>;
}

function App() {
  const { location } = useRouter();
  return (
    <DashboardShell
      brand={<span className="pf-brand">Todos</span>}
      navigation={
        <Link
          className="pf-sidebar-link"
          href="/ui/todos"
          aria-current={location.pathname === "/ui/" || location.pathname.startsWith("/ui/todos") ? "page" : undefined}
        >
          Todos
        </Link>
      }
      toolbar={<ThemeControl />}
    >
      <Routes />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <RouterProvider>
        <App />
      </RouterProvider>
    </ThemeProvider>
  </StrictMode>,
);
