import { useState, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { Link, useLocation } from "../lib/router";
import { useTheme } from "../lib/theme";
import { Button } from "./ui";

const LINKS = [
  { to: "/ui/", testId: "nav-home", label: "Dashboard" },
  { to: "/ui/feedback", testId: "nav-feedback", label: "Feedback" },
  { to: "/ui/topics", testId: "nav-topics", label: "Topics" },
];

export function Layout({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const { theme, setTheme } = useTheme();

  return (
    <div className="min-h-screen">
      <header className="relative z-10 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/ui/" className="font-semibold text-primary">
            Feedback inbox
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="nav-menu-button"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-sm md:hidden"
            >
              Menu
            </button>
            <nav
              className={cn(
                "absolute top-full right-0 left-0 flex-col gap-1 border-b border-border bg-card p-2 shadow-md md:static md:flex md:flex-row md:border-0 md:bg-transparent md:p-0 md:shadow-none",
                menuOpen ? "flex" : "hidden",
              )}
            >
              {LINKS.map((link) => {
                const active = pathname === link.to || (link.to !== "/ui/" && pathname.startsWith(`${link.to}/`));
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    data-testid={link.testId}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-sm transition-colors hover:bg-accent",
                      active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground",
                    )}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>
            <Button
              variant="ghost"
              size="sm"
              data-testid="theme-toggle"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? "Light theme" : "Dark theme"}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
