import type { ReactNode } from "react";
import { motion } from "motion/react";
import { DetailPage } from "./pages/DetailPage";
import { FormPage } from "./pages/FormPage";
import { ListPage } from "./pages/ListPage";
import { Link, useLocation } from "./lib/router";
import { RESOURCES, RESOURCE_KEYS, isResourceKey } from "./lib/resources";
import { useTheme } from "./lib/theme";
import { Button } from "./ui/kit";

export function App() {
  const { pathname } = useLocation();
  const parts = pathname.replace(/^\/ui/, "").split("/").filter((part) => part !== "");
  const key = parts[0] ?? "trucks";
  if (!isResourceKey(key)) {
    return <Shell>{<p className="text-muted">Page not found.</p>}</Shell>;
  }
  const res = RESOURCES[key];

  let page: ReactNode = <p className="text-muted">Page not found.</p>;
  if (parts.length === 1) {
    page = <ListPage res={res} />;
  } else if (parts.length === 2 && parts[1] === "new") {
    page = <FormPage res={res} />;
  } else if (parts.length === 2) {
    page = <DetailPage res={res} id={parts[1] ?? ""} />;
  } else if (parts.length === 3 && parts[2] === "edit") {
    page = <FormPage res={res} id={parts[1] ?? ""} />;
  }

  return (
    <Shell>
      <motion.div
        key={pathname}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
      >
        {page}
      </motion.div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-4">
            <span className="font-semibold">Dispatch desk</span>
            <nav className="flex gap-1">
              {RESOURCE_KEYS.map((key) => (
                <Link
                  key={key}
                  to={`/ui/${key}`}
                  className="rounded-md px-2 py-1 text-muted hover:bg-surface-raised hover:text-foreground"
                >
                  {RESOURCES[key].title}
                </Link>
              ))}
            </nav>
          </div>
          <Button variant="outline" onClick={toggle} aria-label="Toggle theme">
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-4">{children}</main>
    </div>
  );
}
