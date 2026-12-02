import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "panel-frame-ui/styles.css";
import "./styles.css";
import { Link, useLocationPath } from "./router.tsx";
import { ItemDetailPage, ItemFormPage, ItemsListPage } from "./items-pages.tsx";

// The routes of the app, under /ui/.
function Page() {
  const path = useLocationPath().replace(/\/+$/, "") || "/";

  if (path === "/ui" || path === "/ui/items") return <ItemsListPage />;
  if (path === "/ui/items/new") return <ItemFormPage mode="create" />;

  const edit = /^\/ui\/items\/([^/]+)\/edit$/.exec(path);
  if (edit) return <ItemFormPage mode="edit" id={decodeURIComponent(edit[1] ?? "")} />;

  const detail = /^\/ui\/items\/([^/]+)$/.exec(path);
  if (detail) return <ItemDetailPage id={decodeURIComponent(detail[1] ?? "")} />;

  return (
    <section className="page">
      <h1>Not found</h1>
      <p>
        There is no such page. <Link to="/ui/items">Go to items</Link>
      </p>
    </section>
  );
}

function App() {
  return (
    <main className="shell">
      <header className="topbar">
        <Link to="/ui/items">Inventory</Link>
      </header>
      <Page />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
