import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { motion } from "motion/react";
import "./styles.css";
import { queryClient, currentUser, USER_KEY, ROLE_KEY } from "./lib/api.ts";
import { Link, useLocation, ui } from "./lib/router.tsx";
import { Button, Input, Select, cn } from "./components/ui.tsx";
import { LocationDetail, LocationForm, LocationsList } from "./pages/locations.tsx";
import { WorkOrderDetail, WorkOrderForm, WorkOrdersList } from "./pages/workOrders.tsx";
import { CommentDetail, CommentForm, CommentsList } from "./pages/comments.tsx";

const THEME_KEY = "panel-frame-theme";

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(THEME_KEY);
    } catch {
      /* ignore */
    }
    const t = stored === "light" || stored === "dark" ? stored : theme;
    document.documentElement.dataset.theme = t;
    document.documentElement.style.colorScheme = t;
    if (t !== theme) setTheme(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore */
    }
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    setTheme(next);
  };
  return { theme, toggle };
}

function SignIn() {
  const [open, setOpen] = useState(false);
  const user = currentUser();
  const [id, setId] = useState(user.id ?? "");
  const [role, setRole] = useState(user.role ?? "");
  const apply = (nextId: string, nextRole: string) => {
    if (nextId.trim()) localStorage.setItem(USER_KEY, nextId.trim());
    else localStorage.removeItem(USER_KEY);
    if (nextRole) localStorage.setItem(ROLE_KEY, nextRole);
    else localStorage.removeItem(ROLE_KEY);
    setOpen(false);
    queryClient.invalidateQueries();
  };
  return (
    <div className="relative">
      <Button variant="outline" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {user.id ? `${user.id}${user.role ? ` · ${user.role}` : ""}` : "Sign in"}
      </Button>
      {open ? (
        <motion.form
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          onSubmit={(e) => {
            e.preventDefault();
            apply(id, role);
          }}
          className="absolute right-0 z-20 mt-1 flex w-64 flex-col gap-2 rounded-lg border border-border bg-card p-3 shadow-xl"
        >
          <label className="text-xs text-muted-foreground" htmlFor="signin-user">
            User name
          </label>
          <Input id="signin-user" value={id} onChange={(e) => setId(e.target.value)} />
          <label className="text-xs text-muted-foreground" htmlFor="signin-role">
            Role
          </label>
          <Select id="signin-role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">(none)</option>
            <option value="technician">technician</option>
            <option value="supervisor">supervisor</option>
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => apply("", "")}>
              Sign out
            </Button>
            <Button type="submit" size="sm">
              Use
            </Button>
          </div>
        </motion.form>
      ) : null}
    </div>
  );
}

const NAV = [
  { path: "locations", label: "Locations" },
  { path: "work-orders", label: "Work orders" },
  { path: "comments", label: "Comments" },
];

function Shell() {
  const { pathname, search } = useLocation();
  const { theme, toggle } = useTheme();
  const rest = pathname.replace(/^\/ui\/?/, "").replace(/\/$/, "");
  const parts = rest ? rest.split("/").map(decodeURIComponent) : [];
  const section = parts[0] ?? "locations";

  let page: React.ReactNode;
  const [res, id, sub] = parts;
  if (!res || res === "locations") {
    if (!id) page = <LocationsList />;
    else if (id === "new") page = <LocationForm />;
    else if (sub === "edit") page = <LocationForm id={id} />;
    else page = <LocationDetail id={id} />;
  } else if (res === "work-orders") {
    if (!id) page = <WorkOrdersList search={search} />;
    else if (id === "new") page = <WorkOrderForm />;
    else if (sub === "edit") page = <WorkOrderForm id={id} />;
    else page = <WorkOrderDetail id={id} />;
  } else if (res === "comments") {
    if (!id) page = <CommentsList />;
    else if (id === "new") page = <CommentForm defaultWorkOrderId={search.get("workOrderId") ?? ""} />;
    else page = <CommentDetail id={id} />;
  } else {
    page = <p className="text-muted-foreground">Nothing here.</p>;
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
          <Link href={ui("/")} className="flex items-center gap-2 text-sm font-semibold">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-primary" />
            Facilities
          </Link>
          <nav className="flex flex-wrap items-center gap-1" aria-label="Main">
            {NAV.map((n) => {
              const active = section === n.path;
              return (
                <Link
                  key={n.path}
                  href={ui(`/${n.path}`)}
                  data-testid={`nav-${n.path}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                    active && "text-foreground",
                  )}
                >
                  {active ? (
                    <motion.span layoutId="nav-pill" className="absolute inset-0 -z-10 rounded-md bg-muted" transition={{ type: "spring", stiffness: 500, damping: 35 }} />
                  ) : null}
                  {n.label}
                </Link>
              );
            })}
            <Link
              href={ui("/work-orders?assigneeId=me")}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              My work
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={toggle} aria-label="Toggle theme">
              {theme === "dark" ? "☀ Light" : "☾ Dark"}
            </Button>
            <SignIn />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-4" key={pathname}>
        {page}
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
