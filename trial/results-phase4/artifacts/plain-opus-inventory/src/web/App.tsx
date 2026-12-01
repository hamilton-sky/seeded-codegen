import { DashboardShell, ThemeControl } from "panel-frame-ui";
import { Alert, PageHeader } from "panel-frame-ui";
import { ItemDetail } from "./pages/ItemDetail.tsx";
import { ItemForm } from "./pages/ItemForm.tsx";
import { ItemsList } from "./pages/ItemsList.tsx";
import { Link, useLocation } from "./router.tsx";

function Page({ path }: { path: string }) {
  if (path === "/" || path === "/items") return <ItemsList />;
  if (path === "/items/new") return <ItemForm />;
  const edit = /^\/items\/([^/]+)\/edit$/.exec(path);
  if (edit) return <ItemForm key={`edit-${edit[1]}`} id={decodeURIComponent(edit[1]!)} />;
  const detail = /^\/items\/([^/]+)$/.exec(path);
  if (detail) return <ItemDetail key={detail[1]} id={decodeURIComponent(detail[1]!)} />;
  return (
    <>
      <PageHeader title="Not found" />
      <Alert tone="error" data-testid="items-alert">
        Not found
      </Alert>
    </>
  );
}

export function App() {
  const { path } = useLocation();
  const onItems = path === "/" || path.startsWith("/items");
  return (
    <DashboardShell
      brand={<span className="pf-brand">Inventory</span>}
      navigation={
        <div className="pf-sidebar-group">
          <span className="pf-sidebar-group-label">Warehouse</span>
          <Link className="pf-sidebar-link" to="/items" aria-current={onItems ? "page" : undefined}>
            Items
          </Link>
        </div>
      }
      toolbar={<ThemeControl label="Theme" />}
    >
      <Page key={path} path={path} />
    </DashboardShell>
  );
}
