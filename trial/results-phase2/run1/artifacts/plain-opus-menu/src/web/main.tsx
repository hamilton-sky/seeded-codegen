import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import "./styles.css";
import { applyTheme, cn, currentTheme, Link, queryClient, useLocation, type Theme } from "./lib";
import { RESOURCES, type ResourceDef } from "./resources";
import { DetailPage, FormPage, ListPage, NotFound } from "./pages";
import { useNav } from "./stores";
import { Button } from "./ui";

function Routes() {
  const { pathname } = useLocation();
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return <ListPage key="home" def={RESOURCES[0]} />;
  const def: ResourceDef | undefined = RESOURCES.find((r) => r.path === parts[0]);
  if (!def) return <NotFound />;
  if (parts.length === 1) return <ListPage key={def.path} def={def} />;
  if (parts.length === 2 && parts[1] === "new") return <FormPage key={`${def.path}-new`} def={def} />;
  if (parts.length === 2) return <DetailPage key={`${def.path}-${parts[1]}`} def={def} id={parts[1]} />;
  if (parts.length === 3 && parts[2] === "edit")
    return <FormPage key={`${def.path}-${parts[1]}-edit`} def={def} id={parts[1]} />;
  return <NotFound />;
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme());
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={theme === "dark" ? "Use the light theme" : "Use the dark theme"}
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        applyTheme(next);
        setTheme(next);
      }}
    >
      <span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
    </Button>
  );
}

function Shell() {
  const { pathname } = useLocation();
  const open = useNav((s) => s.open);
  const toggle = useNav((s) => s.toggle);
  const close = useNav((s) => s.close);
  useEffect(() => close(), [pathname, close]);
  const section = pathname.replace(/^\/ui\/?/, "").split("/")[0] || RESOURCES[0].path;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/ui/" className="mr-4 flex items-baseline gap-2">
            <span className="font-serif text-xl font-semibold tracking-tight">Carte</span>
            <span className="text-xs text-muted-foreground">menu costing</span>
          </Link>
          <nav
            aria-label="Main"
            className={cn(
              "order-last w-full flex-col gap-1 md:order-none md:flex md:w-auto md:flex-row",
              open ? "flex" : "hidden",
            )}
          >
            {RESOURCES.map((r) => (
              <Link
                key={r.path}
                href={`/ui/${r.path}`}
                data-testid={`nav-${r.path}`}
                aria-current={section === r.path ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm transition-colors hover:bg-accent",
                  section === r.path && "bg-accent font-medium text-primary",
                )}
              >
                {r.title}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Button
              variant="outline"
              size="icon"
              className="md:hidden"
              data-testid="nav-menu-button"
              aria-label="Menu"
              aria-expanded={open}
              onClick={toggle}
            >
              <span aria-hidden="true">☰</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Routes />
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  </StrictMode>,
);
