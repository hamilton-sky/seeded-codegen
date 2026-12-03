import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { Alert, Button, cn } from "./components/ui";
import { isResource, resourceOrder, resources, type ResourceKey } from "./lib/resources";
import { Link, useLocation } from "./lib/router";
import { DetailPage } from "./pages/DetailPage";
import { FormPage } from "./pages/FormPage";
import { ListPage } from "./pages/ListPage";

const THEME_KEY = "panel-frame-theme";
type Theme = "light" | "dark";

function readTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === "light" || t === "dark") return t;
  } catch {
    /* ignore */
  }
  return "dark";
}

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY) setTheme(readTheme());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore */
    }
    setTheme(next);
  };
  return [theme, toggle];
}

function route(pathname: string) {
  const rest = pathname.replace(/^\/ui\/?/, "");
  const parts = rest.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { res: "trucks" as ResourceKey, view: "list" as const };
  const [path, a, b] = parts;
  if (!isResource(path) || parts.length > 3) return null;
  if (!a) return { res: path, view: "list" as const };
  if (a === "new" && !b) return { res: path, view: "new" as const };
  if (!b) return { res: path, view: "detail" as const, id: a };
  if (b === "edit") return { res: path, view: "edit" as const, id: a };
  return null;
}

export function App() {
  const { pathname } = useLocation();
  const [theme, toggleTheme] = useTheme();
  const r = route(pathname);

  let page;
  if (!r) {
    page = <Alert>There is no page at {pathname}.</Alert>;
  } else {
    const res = resources[r.res];
    if (r.view === "list") page = <ListPage res={res} />;
    else if (r.view === "new") page = <FormPage res={res} />;
    else if (r.view === "edit") page = <FormPage res={res} id={r.id} />;
    else page = <DetailPage res={res} id={r.id} />;
  }

  return (
    <div className="min-h-screen bg-background text-fg">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-6xl items-center gap-4 px-4">
          <Link href="/ui/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid size-6 place-items-center rounded bg-accent text-[11px] font-bold text-accent-fg">
              DD
            </span>
            <span className="hidden sm:inline">Dispatch desk</span>
          </Link>
          <nav className="flex items-center gap-1">
            {resourceOrder.map((key) => {
              const active = r?.res === key;
              return (
                <Link
                  key={key}
                  href={`/ui/${key}`}
                  className={cn(
                    "relative rounded-md px-2.5 py-1 text-[13px] transition-colors",
                    active ? "text-fg" : "text-muted hover:text-fg",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill"
                      className="absolute inset-0 rounded-md bg-raised"
                      transition={{ type: "spring", stiffness: 500, damping: 38 }}
                    />
                  )}
                  <span className="relative">{resources[key].title}</span>
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto">
            <Button variant="ghost" size="sm" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === "dark" ? "☀ Light" : "☾ Dark"}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5">
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
        >
          {page}
        </motion.div>
      </main>
    </div>
  );
}
