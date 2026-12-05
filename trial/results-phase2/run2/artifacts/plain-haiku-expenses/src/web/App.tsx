import { Alert } from './components/ui.tsx';
import { Shell } from './components/shell.tsx';
import { CostCentreDetailPage, CostCentreFormPage, CostCentreListPage } from './pages/cost-centres.tsx';
import { ExpenseDetailPage, ExpenseFormPage, ExpenseListPage } from './pages/expenses.tsx';
import { useLocation } from './lib/router.tsx';

// The client routes under /ui/. Each resource has a list, a new form, a detail page and an edit form.

function routeFor(parts: string[]) {
  const [resource, id, action] = parts;
  if (resource === undefined) return <CostCentreListPage />;

  if (resource === 'cost-centres') {
    if (id === undefined) return <CostCentreListPage />;
    if (id === 'new' && action === undefined) return <CostCentreFormPage />;
    if (action === 'edit' && parts.length === 3) return <CostCentreFormPage id={id} />;
    if (action === undefined) return <CostCentreDetailPage id={id} />;
  }

  if (resource === 'expenses') {
    if (id === undefined) return <ExpenseListPage />;
    if (id === 'new' && action === undefined) return <ExpenseFormPage />;
    if (action === 'edit' && parts.length === 3) return <ExpenseFormPage id={id} />;
    if (action === undefined) return <ExpenseDetailPage id={id} />;
  }

  return <Alert data-testid="page-alert">Page not found.</Alert>;
}

export function App() {
  const { pathname } = useLocation();
  const parts = pathname
    .replace(/^\/ui\/?/, '')
    .split('/')
    .filter((part) => part !== '')
    .map((part) => decodeURIComponent(part));
  return <Shell>{routeFor(parts)}</Shell>;
}
