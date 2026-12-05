import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Alert, Button, Link } from "./components/ui";
import { cn, setTheme, useLocation, useTheme } from "./lib/core";
import { DetailPage } from "./pages/DetailPage";
import { FormPage } from "./pages/FormPage";
import { ListPage } from "./pages/ListPage";
import { resourceOf, resources } from "./resources";

function route(pathname: string) {
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { spec: resources[0]!, page: "list" as const };
  const spec = resourceOf(parts[0]!);
  if (!spec) return null;
  if (parts.length === 1) return { spec, page: "list" as const };
  if (parts.length === 2 && parts[1] === "new") return { spec, page: "new" as const };
  if (parts.length === 2) return { spec, page: "detail" as const, id: parts[1]! };
  if (parts.length === 3 && parts[2] === "edit") return { spec, page: "edit" as const, id: parts[1]! };
  return null;
}

function Nav({ current, onNavigate }: { current?: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {resources.map((r) => (
        <Link
          key={r.path}
          href={`/ui/${r.path}`}
          data-testid={`nav-${r.path}`}
          onClick={onNavigate}
          aria-current={current === r.path ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-2 text-sm transition-colors hover:bg-raised",
            current === r.path ? "bg-raised font-semibold text-accent" : "text-text",
          )}
        >
          {r.title}
        </Link>
      ))}
    </nav>
  );
}

function ThemeToggle() {
  const theme = useTheme();
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label="Toggle theme"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
    >
      {theme === "dark" ? "☀ Light" : "☾ Dark"}
    </Button>
  );
}

export function App() {
  const { pathname, href } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const r = route(pathname);
  useEffect(() => setMenuOpen(false), [pathname]);

  let page;
  if (!r) page = <Alert data-testid="home-alert">There is no page at {pathname}.</Alert>;
  else if (r.page === "list") page = <ListPage key={r.spec.path} spec={r.spec} />;
  else if (r.page === "new") page = <FormPage key={`${r.spec.path}-new`} spec={r.spec} />;
  else if (r.page === "edit") page = <FormPage key={`${r.spec.path}-${r.id}-edit`} spec={r.spec} id={r.id} />;
  else page = <DetailPage key={`${r.spec.path}-${r.id}`} spec={r.spec} id={r.id} />;

  const brand = (
    <div>
      <div className="font-serif text-xl font-semibold tracking-tight">Menu costing</div>
      <div className="text-xs text-muted">What each dish costs us, and what we keep</div>
    </div>
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="hidden border-r border-border bg-surface/70 p-5 md:flex md:flex-col md:gap-6">
        {brand}
        <Nav current={r?.spec.path} />
        <div className="mt-auto">
          <ThemeToggle />
        </div>
      </aside>

      <header className="flex items-center justify-between border-b border-border bg-surface/80 px-4 py-3 md:hidden">
        {brand}
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button
            variant="outline"
            size="sm"
            data-testid="nav-menu-button"
            aria-expanded={menuOpen}
            aria-label="Menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            ☰ Menu
          </Button>
        </div>
      </header>
      <AnimatePresence>
        {menuOpen ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.15 }}
            className="overflow-hidden border-b border-border bg-surface px-3 py-2 md:hidden"
          >
            <Nav current={r?.spec.path} onNavigate={() => setMenuOpen(false)} />
          </motion.div>
        ) : null}
      </AnimatePresence>

      <main className="mx-auto w-full max-w-6xl px-4 py-8 md:px-10">
        <motion.div key={href.split("?")[0]} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }}>
          {page}
        </motion.div>
      </main>
    </div>
  );
}
