import "./styles.css";
import { StrictMode, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig, motion } from "motion/react";
import { queryClient } from "./lib/api.ts";
import { Link, useLocation } from "./lib/router.tsx";
import { applyTheme, useSession, useTheme } from "./lib/session.ts";
import { Button, Input, Select, cn } from "./components/ui.tsx";
import { LocationDetail, LocationForm, LocationsList } from "./pages/locations.tsx";
import { WorkOrderDetail, WorkOrderForm, WorkOrdersList } from "./pages/workOrders.tsx";
import { CommentDetail, CommentForm, CommentsList } from "./pages/comments.tsx";

const NAV = [
  { path: "locations", label: "Locations" },
  { path: "work-orders", label: "Work orders" },
  { path: "comments", label: "Comments" },
] as const;

function SessionControl() {
  const { userId, role, signIn, signOut } = useSession();
  const [name, setName] = useState("");
  const [newRole, setNewRole] = useState("");
  if (userId) {
    return (
      <div className="flex items-center gap-2 text-xs">
        <span className="grid size-6 place-items-center rounded-full bg-primary/20 text-[11px] font-semibold uppercase text-primary">
          {userId.slice(0, 1)}
        </span>
        <span>
          {userId}
          {role ? <span className="text-muted-foreground"> · {role}</span> : null}
        </span>
        <Button variant="ghost" size="xs" onClick={signOut}>
          Sign out
        </Button>
      </div>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) signIn(name.trim(), newRole || null);
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-1.5" aria-label="Sign in">
      <Input aria-label="User name" placeholder="User name" value={name} onChange={(e) => setName(e.target.value)} className="h-7 w-28" />
      <Select aria-label="Role" value={newRole} onChange={(e) => setNewRole(e.target.value)} className="h-7 w-28">
        <option value="">No role</option>
        <option value="technician">technician</option>
        <option value="supervisor">supervisor</option>
      </Select>
      <Button type="submit" size="sm">
        Sign in
      </Button>
    </form>
  );
}

function Shell({ children, section }: { children: ReactNode; section: string }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
          <Link href="/ui/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid size-6 place-items-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">WO</span>
            Facilities
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1 overflow-x-auto">
            {NAV.map((n) => (
              <Link
                key={n.path}
                href={`/ui/${n.path}`}
                data-testid={`nav-${n.path}`}
                aria-current={section === n.path ? "page" : undefined}
                className={cn(
                  "relative rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                  section === n.path && "text-foreground",
                )}
              >
                {section === n.path ? (
                  <motion.span layoutId="nav-pill" className="absolute inset-0 -z-10 rounded-md bg-muted" transition={{ type: "spring", stiffness: 500, damping: 35 }} />
                ) : null}
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <SessionControl />
            <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={toggle} title="Toggle theme">
              {theme === "dark" ? "☀" : "☾"}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-5">{children}</main>
    </div>
  );
}

function NotFound() {
  return (
    <div className="py-16 text-center text-sm text-muted-foreground">
      This page does not exist. <Link href="/ui/" className="text-primary underline">Go home</Link>
    </div>
  );
}

function route(pathname: string): { section: string; page: ReactNode } {
  const segs = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [res, a, b] = segs;
  if (!res) return { section: "locations", page: <LocationsList /> };
  const pick = (list: ReactNode, form: (id?: string) => ReactNode, detail: (id: string) => ReactNode) => {
    if (!a) return list;
    if (a === "new" && !b) return form();
    if (b === "edit" && segs.length === 3) return form(a);
    if (!b) return detail(a);
    return <NotFound />;
  };
  if (res === "locations") {
    return {
      section: res,
      page: pick(<LocationsList />, (id) => <LocationForm key={id ?? "new"} id={id} />, (id) => <LocationDetail key={id} id={id} />),
    };
  }
  if (res === "work-orders") {
    return {
      section: res,
      page: pick(<WorkOrdersList />, (id) => <WorkOrderForm key={id ?? "new"} id={id} />, (id) => <WorkOrderDetail key={id} id={id} />),
    };
  }
  if (res === "comments") {
    return {
      section: res,
      page: pick(<CommentsList />, (id) => (id ? <NotFound /> : <CommentForm />), (id) => <CommentDetail key={id} id={id} />),
    };
  }
  return { section: "", page: <NotFound /> };
}

function App() {
  const { pathname } = useLocation();
  const { section, page } = route(pathname);
  return (
    <Shell section={section}>
      <motion.div
        key={pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
      >
        {page}
      </motion.div>
    </Shell>
  );
}

applyTheme(useTheme.getState().theme);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
