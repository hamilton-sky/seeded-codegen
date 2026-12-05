import { useState, type ReactNode } from "react";
import { DishDetail, DishEdit, DishList, DishNew } from "./pages/dishes";
import { IngredientDetail, IngredientEdit, IngredientList, IngredientNew } from "./pages/ingredients";
import { Link, ui, useLocation } from "./router";
import { applyTheme, readTheme, type Theme } from "./theme";
import { Alert, Button, PageFrame, cn } from "./ui";

export function App() {
  const location = useLocation();
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const parts = location.pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean);
  const section = parts[0] ?? "ingredients";

  function toggleTheme(): void {
    const next: Theme = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex w-full items-center justify-between gap-4 md:w-auto">
            <Link to={ui("/ingredients")} className="font-serif text-lg font-semibold tracking-tight">
              Menu costing
            </Link>
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden"
              data-testid="nav-menu-button"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              Menu
            </Button>
          </div>

          <nav className={cn("w-full flex-col gap-1 md:flex md:w-auto md:flex-row", menuOpen ? "flex" : "hidden")}>
            <NavItem to={ui("/ingredients")} label="Ingredients" testId="nav-ingredients" active={section === "ingredients"} />
            <NavItem to={ui("/dishes")} label="Dishes" testId="nav-dishes" active={section === "dishes"} />
          </nav>

          <Button variant="outline" size="sm" data-testid="theme-toggle" onClick={toggleTheme}>
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <div key={location.pathname}>{route(parts)}</div>
      </main>
    </div>
  );
}

function NavItem({ to, label, testId, active }: { to: string; label: string; testId: string; active: boolean }) {
  return (
    <Link
      to={to}
      data-testid={testId}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
        active ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );
}

/** The pages, by their path under /ui. */
function route(parts: string[]): ReactNode {
  const [resource, id, action] = parts;
  if (resource === undefined || resource === "ingredients") {
    if (id === undefined) return <IngredientList />;
    if (id === "new" && action === undefined) return <IngredientNew />;
    if (action === undefined) return <IngredientDetail id={id} />;
    if (action === "edit") return <IngredientEdit id={id} />;
  }
  if (resource === "dishes") {
    if (id === undefined) return <DishList />;
    if (id === "new" && action === undefined) return <DishNew />;
    if (action === undefined) return <DishDetail id={id} />;
    if (action === "edit") return <DishEdit id={id} />;
  }
  return (
    <PageFrame title="Not found">
      <Alert testId="app-alert">There is no page at this address.</Alert>
    </PageFrame>
  );
}
