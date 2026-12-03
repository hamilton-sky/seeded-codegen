import type { ReactNode } from "react";
import { Link, useLocation } from "../lib/router";
import { useTheme } from "../lib/theme";
import { cn } from "../lib/utils";
import { resources } from "../resources";
import { Button } from "./ui";

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { theme, setTheme } = useTheme();
  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="flex w-44 shrink-0 flex-col gap-1 border-r border-border bg-card p-3">
        <div className="px-2 pb-3 text-sm font-semibold">Dispatch desk</div>
        {resources.map((resource) => {
          const base = `/ui/${resource.path}`;
          const active = pathname === base || pathname.startsWith(`${base}/`);
          return (
            <Link
              key={resource.path}
              to={base}
              className={cn(
                "rounded-md px-2 py-1.5 text-sm",
                active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {resource.plural}
            </Link>
          );
        })}
        <div className="mt-auto pt-3">
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-5">{children}</main>
    </div>
  );
}
