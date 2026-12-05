import { motion } from "motion/react";
import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";

import { cn } from "./ui";

export const RESOURCES = [
  { path: "dishes", title: "Dishes" },
  { path: "ingredients", title: "Ingredients" },
  { path: "dish-lines", title: "Dish lines" },
];

export function Layout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/dishes" className="font-serif text-lg font-semibold tracking-tight">
            Menu costing
          </Link>
          <button
            type="button"
            data-testid="nav-menu-button"
            aria-expanded={open}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-sm shadow-sm md:hidden"
            onClick={() => setOpen((value) => !value)}
          >
            Menu
          </button>
          <nav className={cn(open ? "flex" : "hidden", "w-full flex-col gap-1 md:flex md:w-auto md:flex-row")}>
            {RESOURCES.map((resource) => (
              <NavLink
                key={resource.path}
                to={`/${resource.path}`}
                data-testid={`nav-${resource.path}`}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "rounded-md px-3 py-1.5 text-sm transition-colors hover:bg-muted",
                    isActive ? "bg-muted font-medium text-foreground" : "text-muted-foreground",
                  )
                }
              >
                {resource.title}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          <Outlet />
        </motion.div>
      </main>
    </div>
  );
}
