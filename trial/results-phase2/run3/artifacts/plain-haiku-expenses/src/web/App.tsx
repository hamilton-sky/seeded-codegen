import { motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Input, Select } from './components/ui';
import { CostCentreDetail, CostCentreForm, CostCentresList } from './pages/cost-centres';
import { ExpenseDetail, ExpenseForm, ExpensesList } from './pages/expenses';
import { Link, useLocation } from './router';

function useThemeSetup(): void {
  useEffect(() => {
    const stored = localStorage.getItem('panel-frame-theme');
    document.documentElement.dataset.theme = stored === 'dark' ? 'dark' : 'light';
  }, []);
}

function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('panel-frame-theme', theme);
  }, [theme]);
  return (
    <Button variant="outline" size="sm" onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}>
      {theme === 'dark' ? 'Light theme' : 'Dark theme'}
    </Button>
  );
}

/** Who the UI acts as. Stored under the keys the API client reads. */
function Identity() {
  const [userId, setUserId] = useState(() => localStorage.getItem('codegen-user-id') ?? '');
  const [role, setRole] = useState(() => localStorage.getItem('codegen-user-role') ?? '');
  useEffect(() => {
    if (userId.trim()) localStorage.setItem('codegen-user-id', userId.trim());
    else localStorage.removeItem('codegen-user-id');
  }, [userId]);
  useEffect(() => {
    if (role) localStorage.setItem('codegen-user-role', role);
    else localStorage.removeItem('codegen-user-role');
  }, [role]);
  return (
    <div className="flex items-center gap-2 text-sm">
      <label htmlFor="user-id" className="text-muted-foreground">
        Signed in as
      </label>
      <Input id="user-id" className="h-8 w-36" value={userId} onChange={(e) => setUserId(e.target.value)} />
      <Select id="user-role" className="h-8 w-32" aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">No role</option>
        <option value="manager">Manager</option>
        <option value="finance">Finance</option>
      </Select>
    </div>
  );
}

function Shell({ pathname, children }: { pathname: string; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <span className="font-semibold">Expense reports</span>
          <nav className="flex gap-4 text-sm">
            <Link to="/ui/cost-centres" data-testid="nav-cost-centres" className="hover:underline">
              Cost centres
            </Link>
            <Link to="/ui/expenses" data-testid="nav-expenses" className="hover:underline">
              Expenses
            </Link>
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <Identity />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
        >
          {children}
        </motion.div>
      </main>
    </div>
  );
}

function route(parts: string[]): ReactNode {
  const [resource, id, sub] = parts;
  if (resource === undefined || resource === 'cost-centres') {
    if (id === undefined) return <CostCentresList />;
    if (id === 'new') return <CostCentreForm />;
    if (sub === 'edit') return <CostCentreForm id={id} />;
    return <CostCentreDetail id={id} />;
  }
  if (resource === 'expenses') {
    if (id === undefined) return <ExpensesList />;
    if (id === 'new') return <ExpenseForm />;
    if (sub === 'edit') return <ExpenseForm id={id} />;
    return <ExpenseDetail id={id} />;
  }
  return <p className="text-sm text-muted-foreground">Page not found.</p>;
}

export function App() {
  useThemeSetup();
  const { pathname } = useLocation();
  // "/ui/expenses/<id>/edit" -> ["expenses", "<id>", "edit"]
  const parts = pathname.split('/').filter(Boolean).slice(1);
  return <Shell pathname={pathname}>{route(parts)}</Shell>;
}
