import "panel-frame-ui/styles.css";
import "./theme.css";
import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Button, Card, DashboardShell, MotionProvider, PageTransition, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { queryClient } from "./api.ts";
import { Link, useLocation } from "./router.tsx";
import { useSession } from "./stores.ts";
import { Home } from "./pages/home.tsx";
import { ShiftDetail, ShiftEdit, ShiftNew, ShiftsList } from "./pages/shifts.tsx";
import { SignupDetail, SignupNew, SignupsList } from "./pages/signups.tsx";
import { VolunteerDetail, VolunteerEdit, VolunteerNew, VolunteersList } from "./pages/volunteers.tsx";

const NAV = [
  { path: "shifts", label: "Shifts" },
  { path: "volunteers", label: "Volunteers" },
  { path: "signups", label: "Sign-ups" },
];

function route(pathname: string) {
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [res, id, extra] = parts;
  if (!res) return <Home />;
  if (parts.length > 3) return <NotFound />;
  if (res === "volunteers") {
    if (!id) return <VolunteersList />;
    if (id === "new" && !extra) return <VolunteerNew />;
    if (!extra) return <VolunteerDetail id={id} />;
    if (extra === "edit") return <VolunteerEdit id={id} />;
  }
  if (res === "shifts") {
    if (!id) return <ShiftsList />;
    if (id === "new" && !extra) return <ShiftNew />;
    if (!extra) return <ShiftDetail id={id} />;
    if (extra === "edit") return <ShiftEdit id={id} />;
  }
  if (res === "signups") {
    if (!id) return <SignupsList />;
    if (id === "new" && !extra) return <SignupNew />;
    if (!extra) return <SignupDetail id={id} />;
  }
  return <NotFound />;
}

function NotFound() {
  return (
    <Card>
      <h1>Page not found</h1>
      <p>
        <Link to="/ui/">Back to the dashboard</Link>
      </p>
    </Card>
  );
}

function SessionControl() {
  const { userId, role, set } = useSession();
  const [draftUser, setDraftUser] = useState(userId);
  const [draftRole, setDraftRole] = useState(role);
  useEffect(() => {
    setDraftUser(userId);
    setDraftRole(role);
  }, [userId, role]);
  function signIn(e: FormEvent) {
    e.preventDefault();
    set(draftUser.trim(), draftRole);
    void queryClient.resetQueries();
  }
  function signOut() {
    set("", "");
    void queryClient.resetQueries();
  }
  return (
    <form className="app-session" onSubmit={signIn} aria-label="Who you are">
      <span className="app-session-status">{userId ? `Acting as ${userId}${role ? ` (${role})` : ""}` : "Nobody signed in"}</span>
      <input
        className="pf-input app-session-input"
        aria-label="Acting as"
        placeholder="your user name"
        value={draftUser}
        onChange={(e) => setDraftUser(e.target.value)}
      />
      <select className="pf-input pf-select app-session-input" aria-label="Role" value={draftRole} onChange={(e) => setDraftRole(e.target.value)}>
        <option value="">Volunteer</option>
        <option value="coordinator">Coordinator</option>
      </select>
      <Button type="submit" variant="secondary">
        Sign in
      </Button>
      {userId ? (
        <Button type="button" variant="quiet" onClick={signOut}>
          Sign out
        </Button>
      ) : null}
    </form>
  );
}

function App() {
  const { pathname } = useLocation();
  const section = pathname.replace(/^\/ui\/?/, "").split("/")[0] ?? "";
  useEffect(() => {
    document.querySelector(".pf-mobile-menu-button")?.setAttribute("data-testid", "nav-menu-button");
  });
  useEffect(() => {
    const label = NAV.find((n) => n.path === section)?.label;
    document.title = label ? `${label} · Food bank rota` : "Food bank rota";
  }, [section]);
  return (
    <DashboardShell
      brand={<span className="pf-brand">Food bank rota</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Main">
          <Link to="/ui/" className="pf-sidebar-link" data-testid="nav-home" aria-current={section === "" ? "page" : undefined}>
            Dashboard
          </Link>
          {NAV.map((n) => (
            <Link
              key={n.path}
              to={`/ui/${n.path}`}
              className="pf-sidebar-link"
              data-testid={`nav-${n.path}`}
              aria-current={section === n.path ? "page" : undefined}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      }
      toolbar={
        <div className="app-toolbar">
          <SessionControl />
          <ThemeControl />
        </div>
      }
    >
      <PageTransition transitionKey={pathname}>{route(pathname)}</PageTransition>
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <MotionProvider level="subtle">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);
