import { Shell } from "./components/layout.tsx";
import { Alert, Page } from "./components/ui.tsx";
import { useLocation } from "./lib/router.tsx";
import { CostCentreDetailPage, CostCentreEditPage, CostCentreListPage, CostCentreNewPage } from "./pages/cost-centres.tsx";
import { ExpenseDetailPage } from "./pages/expense-detail.tsx";
import { ExpenseEditPage, ExpenseNewPage } from "./pages/expense-form.tsx";
import { ExpenseListPage } from "./pages/expense-list.tsx";

function Route() {
  const { path } = useLocation();
  const parts = path.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [resource, id, sub] = parts;

  if (parts.length === 0) return <CostCentreListPage key="home" />;
  if (resource === "cost-centres") {
    if (!id) return <CostCentreListPage key="list" />;
    if (id === "new" && !sub) return <CostCentreNewPage />;
    if (!sub) return <CostCentreDetailPage key={id} id={id} />;
    if (sub === "edit" && parts.length === 3) return <CostCentreEditPage key={id} id={id} />;
  }
  if (resource === "expenses") {
    if (!id) return <ExpenseListPage />;
    if (id === "new" && !sub) return <ExpenseNewPage />;
    if (!sub) return <ExpenseDetailPage key={id} id={id} />;
    if (sub === "edit" && parts.length === 3) return <ExpenseEditPage key={id} id={id} />;
  }
  return (
    <Page>
      <Alert>There is no page at {path}.</Alert>
    </Page>
  );
}

export function App() {
  return (
    <Shell>
      <Route />
    </Shell>
  );
}
