import "panel-frame-ui/styles.css";
import "./theme.css";
import { StrictMode, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Checkbox,
  DashboardShell,
  Dialog,
  MotionProvider,
  PageTransition,
  TextField,
  ThemeControl,
  ThemeProvider,
} from "panel-frame-ui";
import { invalidateAll, queryClient } from "./lib/api.ts";
import { Link, useLocation } from "./lib/router.tsx";
import { useSession } from "./lib/session.ts";
import { useTestIdOn } from "./components.tsx";
import { Home } from "./pages/home.tsx";
import { ShiftDetail, ShiftEdit, ShiftNew, ShiftsList } from "./pages/shifts.tsx";
import { SignupDetail, SignupNew, SignupsList } from "./pages/signups.tsx";
import { VolunteerDetail, VolunteerEdit, VolunteerNew, VolunteersList } from "./pages/volunteers.tsx";

function route(path: string) {
  if (path === "/") return <Home />;
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const [res, id, sub] = parts;
  const pages = {
    volunteers: { list: VolunteersList, create: VolunteerNew, detail: VolunteerDetail, edit: VolunteerEdit },
    shifts: { list: ShiftsList, create: ShiftNew, detail: ShiftDetail, edit: ShiftEdit },
    signups: { list: SignupsList, create: SignupNew, detail: SignupDetail, edit: null },
  } as const;
  const p = res ? pages[res as keyof typeof pages] : undefined;
  if (p) {
    if (!id) return <p.list />;
    if (id === "new" && !sub) return <p.create />;
    if (!sub) return <p.detail key={id} id={id} />;
    if (sub === "edit" && p.edit && parts.length === 3) {
      const Edit = p.edit;
      return <Edit key={id} id={id} />;
    }
  }
  return (
    <div className="pf-alert pf-alert-error" role="alert">
      There is no page here. <Link href="/ui/">Go to the dashboard</Link>.
    </div>
  );
}

function SignIn() {
  const { userId, role, signIn, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [coordinator, setCoordinator] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    signIn(name.trim(), coordinator);
    setOpen(false);
    void invalidateAll();
  };
  return (
    <div className="app-session">
      {userId ? (
        <>
          <span className="app-session-who">
            {userId} {role === "coordinator" ? <Badge tone="accent">coordinator</Badge> : null}
          </span>
          <Button
            variant="quiet"
            onClick={() => {
              signOut();
              void invalidateAll();
            }}
          >
            Sign out
          </Button>
        </>
      ) : (
        <Button
          variant="secondary"
          onClick={() => {
            setName("");
            setCoordinator(false);
            setOpen(true);
          }}
        >
          Sign in
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen} title="Sign in" description="Sign in with your user name." showCloseButton>
        {open ? (
          <form onSubmit={submit} className="app-signin">
            <TextField id="signin-name" label="Sign-in name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <Checkbox id="signin-coordinator" label="I am a coordinator" checked={coordinator} onChange={(e) => setCoordinator(e.target.checked)} />
            <Button type="submit">Sign in</Button>
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}

const NAV = [
  { path: "volunteers", text: "Volunteers" },
  { path: "shifts", text: "Shifts" },
  { path: "signups", text: "Sign-ups" },
];

function App() {
  const { path, key } = useLocation();
  useTestIdOn(".pf-mobile-menu-button", "nav-menu-button");
  const section = path.split("/")[1] ?? "";
  return (
    <DashboardShell
      brand={<span className="pf-brand">Food bank rota</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Main">
          <Link className="pf-sidebar-link" href="/ui/" aria-current={path === "/" ? "page" : undefined}>
            Dashboard
          </Link>
          {NAV.map((n) => (
            <Link
              key={n.path}
              className="pf-sidebar-link"
              data-testid={`nav-${n.path}`}
              href={`/ui/${n.path}`}
              aria-current={section === n.path ? "page" : undefined}
            >
              {n.text}
            </Link>
          ))}
        </nav>
      }
      toolbar={
        <div className="app-toolbar">
          <SignIn />
          <ThemeControl />
        </div>
      }
    >
      <PageTransition transitionKey={key.split("?")[0]!} className="app-page">
        {route(path)}
      </PageTransition>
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
