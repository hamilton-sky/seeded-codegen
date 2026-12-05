import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { motion } from "motion/react";
import "./styles.css";
import { cn, queryClient, resourceOf, resources, useLocation } from "./lib";
import { ListPage } from "./list";
import { FormPage } from "./form";
import { DetailPage } from "./detail";
import { Alert, Button, Link } from "./ui";

const THEME_KEY = "panel-frame-theme";

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "light");
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage unavailable */
    }
    setTheme(next);
  };
  return (
    <Button variant="ghost" size="sm" onClick={toggle} aria-label="Switch theme">
      {theme === "dark" ? "☀ Light" : "☾ Dark"}
    </Button>
  );
}

function Page({ pathname, search }: { pathname: string; search: string }) {
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const res = resourceOf(parts[0] ?? resources[0].path);
  if (!res || parts.length > 3 || (parts.length === 3 && parts[2] !== "edit"))
    return <Alert>This page doesn't exist.</Alert>;
  if (parts.length <= 1) return <ListPage res={res} search={search} />;
  if (parts[1] === "new" && parts.length === 2)
    return <FormPage key={`new${search}`} res={res} search={search} />;
  if (parts.length === 3) return <FormPage key={`edit${parts[1]}`} res={res} id={parts[1]} search="" />;
  return <DetailPage key={parts[1]} res={res} id={parts[1]} />;
}

function App() {
  const { pathname, search } = useLocation();
  const current = pathname.replace(/^\/ui\/?/, "").split("/")[0] || resources[0].path;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/ui/" className="font-serif text-lg font-semibold tracking-tight text-fg">
            Menu costing
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-1">
            {resources.map((r) => (
              <Link
                key={r.path}
                href={`/ui/${r.path}`}
                data-testid={`nav-${r.path}`}
                aria-current={current === r.path ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm text-muted transition-colors hover:bg-raised hover:text-fg",
                  current === r.path && "bg-raised text-fg font-medium",
                )}
              >
                {r.title}
              </Link>
            ))}
          </nav>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        >
          <Page pathname={pathname} search={search} />
        </motion.div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
