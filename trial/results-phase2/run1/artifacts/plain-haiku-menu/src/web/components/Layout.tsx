import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { Link, useLocation } from "../lib/router";
import { currentTheme, setTheme, type Theme } from "../lib/theme";
import { cn } from "../lib/utils";
import { Button } from "./ui";

const NAV = [
  { path: "ingredients", label: "Ingredients" },
  { path: "dishes", label: "Dishes" },
];

export function Layout({ children }: { children: ReactNode }) {
  const { path } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setThemeState] = useState<Theme>(currentTheme);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setThemeState(next);
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-surface/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/ui/ingredients" className="font-serif text-lg font-semibold tracking-tight">
            Menu costing
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="nav-menu-button"
              aria-label="Menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="rounded-md border border-border px-3 py-1.5 text-sm md:hidden"
            >
              Menu
            </button>
            <Button variant="ghost" size="sm" data-testid="theme-toggle" onClick={toggleTheme}>
              {theme === "dark" ? "Light theme" : "Dark theme"}
            </Button>
          </div>
          <nav
            className={cn(
              menuOpen ? "flex" : "hidden",
              "w-full flex-col gap-1 md:flex md:w-auto md:flex-row md:gap-4",
            )}
          >
            {NAV.map((item) => {
              const active = path.startsWith(`/ui/${item.path}`);
              return (
                <Link
                  key={item.path}
                  to={`/ui/${item.path}`}
                  data-testid={`nav-${item.path}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors hover:bg-muted-surface",
                    active ? "bg-muted-surface text-primary" : "text-muted",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>
      <motion.main
        key={path}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: "easeOut" }}
        className="mx-auto max-w-6xl px-4 py-8"
      >
        {children}
      </motion.main>
    </div>
  );
}
