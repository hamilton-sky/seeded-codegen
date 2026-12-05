import type { ReactNode } from "react";
import { Layout } from "./components/Layout.tsx";
import { FadeIn, PageHeader } from "./components/ui.tsx";
import { Link, useLocation } from "./lib/router.tsx";
import { CostCentreDetail, CostCentreForm, CostCentreList } from "./pages/costCentres.tsx";
import { ExpenseDetail, ExpenseForm, ExpenseList } from "./pages/expenses.tsx";

function route(pathname: string): ReactNode {
  const rest = pathname.replace(/^\/ui(\/|$)/, "/");
  const seg = rest.split("/").filter(Boolean).map(decodeURIComponent);
  if (seg.length === 0) return <CostCentreList />;
  const [resource, id, sub] = seg;
  if (resource === "cost-centres") {
    if (seg.length === 1) return <CostCentreList />;
    if (seg.length === 2 && id === "new") return <CostCentreForm />;
    if (seg.length === 2 && id) return <CostCentreDetail id={id} />;
    if (seg.length === 3 && id && sub === "edit") return <CostCentreForm id={id} />;
  }
  if (resource === "expenses") {
    if (seg.length === 1) return <ExpenseList />;
    if (seg.length === 2 && id === "new") return <ExpenseForm />;
    if (seg.length === 2 && id) return <ExpenseDetail id={id} />;
    if (seg.length === 3 && id && sub === "edit") return <ExpenseForm id={id} />;
  }
  return (
    <PageHeader
      title="Page not found"
      description={
        <>
          Nothing lives here. Go to <Link to="/ui/expenses" className="underline">expenses</Link>.
        </>
      }
    />
  );
}

export function App() {
  const { pathname } = useLocation();
  return (
    <Layout>
      <FadeIn key={pathname}>{route(pathname)}</FadeIn>
    </Layout>
  );
}
