import { useState } from "react";
import type { ReactNode } from "react";
import { Link, matchRoute, useLocation } from "./lib/router.tsx";
import type { Route } from "./lib/router.tsx";
import { useSession } from "./lib/stores.ts";
import { useTheme } from "./lib/theme.tsx";
import { Alert, Button, Input, Select } from "./components/ui.tsx";
import { cn } from "./lib/form.ts";
import { CostCentreDetail, CostCentreForm, CostCentreList } from "./pages/cost-centres.tsx";
import { ExpenseDetail, ExpenseForm, ExpenseList } from "./pages/expenses.tsx";

export function App() {
  const url = useLocation();
  const route = matchRoute(url.pathname);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/ui/expenses" className="text-base font-semibold">
            Expense claims
          </Link>
          <button
            type="button"
            data-testid="nav-menu-button"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="cursor-pointer rounded-md border px-3 py-1.5 text-sm md:hidden"
          >
            Menu
          </button>
          <nav
            className={cn(
              menuOpen ? "flex" : "hidden",
              "w-full flex-col gap-2 md:flex md:w-auto md:flex-row md:items-center",
            )}
          >
            <NavItem
              to="/ui/cost-centres"
              testId="nav-cost-centres"
              active={route.resource === "cost-centres"}
              onNavigate={() => setMenuOpen(false)}
            >
              Cost centres
            </NavItem>
            <NavItem
              to="/ui/expenses"
              testId="nav-expenses"
              active={route.resource === "expenses"}
              onNavigate={() => setMenuOpen(false)}
            >
              Expenses
            </NavItem>
          </nav>
          <ThemeToggle />
        </div>
        <SignIn />
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <div key={url.pathname}>
          <Page route={route} />
        </div>
      </main>
    </div>
  );
}

function NavItem({
  to,
  testId,
  active,
  onNavigate,
  children,
}: {
  to: string;
  testId: string;
  active: boolean;
  onNavigate: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      data-testid={testId}
      onClick={onNavigate}
      className={cn(
        "rounded-md px-3 py-1.5 text-sm font-medium hover:bg-accent",
        active ? "bg-accent text-accent-foreground" : "text-muted-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <Button variant="outline" size="sm" data-testid="theme-toggle" aria-label="Toggle theme" onClick={toggle}>
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </Button>
  );
}

function SignIn() {
  const userId = useSession((state) => state.userId);
  const role = useSession((state) => state.role);
  const signIn = useSession((state) => state.signIn);
  const [name, setName] = useState(userId ?? "");
  const [roleDraft, setRoleDraft] = useState(role ?? "");

  return (
    <div className="border-t bg-muted/30">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            signIn(name, roleDraft);
          }}
        >
          <Input
            data-testid="sign-in-user"
            aria-label="User name"
            placeholder="User name"
            className="h-8 w-40"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Select
            data-testid="sign-in-role"
            aria-label="Role"
            className="h-8 w-36"
            value={roleDraft}
            onChange={(e) => setRoleDraft(e.target.value)}
          >
            <option value="">No role</option>
            <option value="manager">Manager</option>
            <option value="finance">Finance</option>
          </Select>
          <Button type="submit" size="sm" data-testid="sign-in-submit">
            Sign in
          </Button>
        </form>
        <span data-testid="current-user" className="text-muted-foreground">
          {userId ? `Signed in as ${userId}${role ? ` (${role})` : ""}` : "Nobody signed in"}
        </span>
      </div>
    </div>
  );
}

function Page({ route }: { route: Route }) {
  if (route.resource === "cost-centres") {
    if (route.view === "new") return <CostCentreForm />;
    if (route.view === "edit") return <CostCentreForm id={route.id} />;
    if (route.view === "detail") return <CostCentreDetail id={route.id} />;
    return <CostCentreList />;
  }
  if (route.resource === "expenses") {
    if (route.view === "new") return <ExpenseForm />;
    if (route.view === "edit") return <ExpenseForm id={route.id} />;
    if (route.view === "detail") return <ExpenseDetail id={route.id} />;
    return <ExpenseList />;
  }
  return <Alert testId="not-found">Page not found.</Alert>;
}
