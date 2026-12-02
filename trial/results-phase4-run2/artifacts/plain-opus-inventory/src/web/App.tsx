import { Alert, DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { Link, Router, useRouter } from "./router.tsx";
import { ItemsList } from "./pages/ItemsList.tsx";
import { ItemForm } from "./pages/ItemForm.tsx";
import { ItemDetail } from "./pages/ItemDetail.tsx";

const themePersistence = { type: "localStorage", key: "panel-frame-theme" } as const;

function Routes() {
  const { path } = useRouter();
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);

  if (parts.length === 0) return <ItemsList />;
  if (parts[0] === "items") {
    if (parts.length === 1) return <ItemsList />;
    if (parts.length === 2 && parts[1] === "new") return <ItemForm key="new" />;
    if (parts.length === 2) return <ItemDetail key={parts[1]} id={parts[1]!} />;
    if (parts.length === 3 && parts[2] === "edit") return <ItemForm key={`edit-${parts[1]}`} id={parts[1]} />;
  }
  return <Alert tone="error">Page not found</Alert>;
}

function Shell() {
  const { path } = useRouter();
  const onItems = path === "/" || path.startsWith("/items");
  return (
    <DashboardShell
      brand={<span className="pf-brand">Inventory</span>}
      navigation={
        <Link className="pf-sidebar-link" to="/items" aria-current={onItems ? "page" : undefined}>
          Items
        </Link>
      }
      toolbar={<ThemeControl />}
    >
      <Routes />
    </DashboardShell>
  );
}

export function App() {
  return (
    <ThemeProvider persistence={themePersistence}>
      <Router>
        <Shell />
      </Router>
    </ThemeProvider>
  );
}
