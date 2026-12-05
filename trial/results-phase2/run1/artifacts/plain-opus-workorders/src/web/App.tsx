import { useState } from "react";
import { MotionConfig, motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "./lib/router.tsx";
import { useSession } from "./lib/session.ts";
import { cn } from "./lib/utils.ts";
import { Button, Input, Select } from "./components/ui.tsx";
import { LocationDetail, LocationForm, LocationsList } from "./pages/locations.tsx";
import { WorkOrderDetail, WorkOrderForm, WorkOrdersList } from "./pages/workOrders.tsx";
import { CommentDetail, CommentForm, CommentsList } from "./pages/comments.tsx";

function route(pathname: string) {
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [res, id, sub] = parts;
  if (!res) return <LocationsList />;
  if (res === "locations") {
    if (!id) return <LocationsList />;
    if (id === "new") return <LocationForm />;
    if (sub === "edit") return <LocationForm id={id} />;
    return <LocationDetail id={id} />;
  }
  if (res === "work-orders") {
    if (!id) return <WorkOrdersList />;
    if (id === "new") return <WorkOrderForm />;
    if (sub === "edit") return <WorkOrderForm id={id} />;
    return <WorkOrderDetail id={id} />;
  }
  if (res === "comments") {
    if (!id) return <CommentsList />;
    if (id === "new") return <CommentForm />;
    return <CommentDetail id={id} />;
  }
  return (
    <div className="py-16 text-center text-muted-foreground">
      Nothing here. <Link to="/work-orders" className="text-primary underline">Go to work orders</Link>
    </div>
  );
}

const NAV = [
  { path: "locations", text: "Locations" },
  { path: "work-orders", text: "Work orders" },
  { path: "comments", text: "Comments" },
];

function SignIn() {
  const { userId, role, signIn, signOut } = useSession();
  const qc = useQueryClient();
  const [draft, setDraft] = useState(userId ?? "");
  const [draftRole, setDraftRole] = useState(role ?? "");
  if (userId) {
    return (
      <div className="flex items-center gap-2 text-xs">
        <span className="hidden sm:inline text-muted-foreground">Signed in as</span>
        <span className="font-medium">{userId}</span>
        {role ? <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{role}</span> : null}
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            signOut();
            qc.invalidateQueries();
          }}
        >
          Sign out
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft.trim()) return;
        signIn(draft.trim(), draftRole || null);
        qc.invalidateQueries();
      }}
    >
      <Input aria-label="User name" placeholder="User name" value={draft} onChange={(e) => setDraft(e.target.value)} className="h-7 w-28 text-xs" />
      <Select aria-label="Role" value={draftRole} onChange={(e) => setDraftRole(e.target.value)} className="h-7 w-28 text-xs">
        <option value="">No role</option>
        <option value="technician">technician</option>
        <option value="supervisor">supervisor</option>
      </Select>
      <Button size="sm" type="submit">
        Sign in
      </Button>
    </form>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useSession();
  return (
    <Button size="icon" variant="ghost" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
      <motion.span key={theme} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} className="text-base leading-none">
        {theme === "dark" ? "☾" : "☀"}
      </motion.span>
    </Button>
  );
}

export function App() {
  const { pathname } = useLocation();
  const section = pathname.replace(/^\/ui\/?/, "").split("/")[0] || "locations";
  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 500, damping: 38 }}>
      <div className="min-h-screen">
        <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
            <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">WO</span>
              <span className="text-sm">Facilities</span>
            </Link>
            <nav aria-label="Main" className="flex flex-wrap items-center gap-0.5">
              {NAV.map((n) => (
                <Link
                  key={n.path}
                  to={`/${n.path}`}
                  data-testid={`nav-${n.path}`}
                  aria-current={section === n.path ? "page" : undefined}
                  className={cn(
                    "relative rounded-md px-2.5 py-1 text-[13px] transition-colors hover:text-foreground",
                    section === n.path ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {section === n.path ? <motion.span layoutId="nav-pill" className="absolute inset-0 -z-10 rounded-md bg-muted" /> : null}
                  {n.text}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <SignIn />
              <ThemeToggle />
            </div>
          </div>
        </header>
        <motion.main
          key={pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="mx-auto max-w-7xl px-4 py-4"
        >
          {route(pathname)}
        </motion.main>
      </div>
    </MotionConfig>
  );
}
