import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, DashboardShell, Dialog, Form, PageTransition, TextField, ThemeControl } from "panel-frame-ui";
import { invalidateAll } from "./api.ts";
import { Link, useLocation } from "./router.tsx";
import { useSession } from "./stores.ts";
import { Home } from "./pages/home.tsx";
import { ShiftDetail, ShiftForm, ShiftList } from "./pages/shifts.tsx";
import { SignupDetail, SignupForm, SignupList } from "./pages/signups.tsx";
import { VolunteerDetail, VolunteerForm, VolunteerList } from "./pages/volunteers.tsx";

const NAV = [
  { path: "volunteers", label: "Volunteers" },
  { path: "shifts", label: "Shifts" },
  { path: "signups", label: "Sign-ups" },
];

function route(path: string) {
  const parts = path.split("/").filter(Boolean);
  const [resource, id, sub] = parts;
  if (!resource) return <Home />;
  const pages: Record<string, { list: () => React.ReactNode; detail: (id: string) => React.ReactNode; form: (id?: string) => React.ReactNode; editable: boolean }> = {
    volunteers: { list: () => <VolunteerList />, detail: (i) => <VolunteerDetail id={i} />, form: (i) => <VolunteerForm id={i} />, editable: true },
    shifts: { list: () => <ShiftList />, detail: (i) => <ShiftDetail id={i} />, form: (i) => <ShiftForm id={i} />, editable: true },
    signups: { list: () => <SignupList />, detail: (i) => <SignupDetail id={i} />, form: () => <SignupForm />, editable: false },
  };
  const page = pages[resource];
  if (!page) return <NotFound />;
  if (!id) return page.list();
  if (id === "new" && !sub) return page.form();
  if (!sub) return page.detail(id);
  if (sub === "edit" && page.editable && parts.length === 3) return page.form(id);
  return <NotFound />;
}

function NotFound() {
  return (
    <div className="app-notfound">
      <h1>Page not found</h1>
      <Link to="/">Back to the overview</Link>
    </div>
  );
}

function SignIn() {
  const { userId, role, setSession } = useSession();
  const [open, setOpen] = useState(false);
  const [draftUser, setDraftUser] = useState(userId);
  const [draftCoord, setDraftCoord] = useState(role === "coordinator");
  return (
    <>
      <Button
        variant="quiet"
        onClick={() => {
          setDraftUser(userId);
          setDraftCoord(role === "coordinator");
          setOpen(true);
        }}
      >
        {userId ? `${userId}${role === "coordinator" ? " · coordinator" : ""}` : "Sign in"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Who are you?" description="Sign in with your user name.">
        <Form
          onSubmit={(e) => {
            e.preventDefault();
            setSession(draftUser.trim(), draftCoord ? "coordinator" : "");
            setOpen(false);
            void invalidateAll();
          }}
          actions={
            <>
              <Button type="submit">Sign in</Button>
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  setSession("", "");
                  setOpen(false);
                  void invalidateAll();
                }}
              >
                Sign out
              </Button>
            </>
          }
        >
          <TextField id="signin-user" label="Signed in as" value={draftUser} onChange={(e) => setDraftUser(e.target.value)} />
          <Checkbox id="signin-coordinator" label="Coordinator role" checked={draftCoord} onChange={(e) => setDraftCoord(e.target.checked)} />
        </Form>
      </Dialog>
    </>
  );
}

export function App() {
  const { path, key } = useLocation();
  const shellRef = useRef<HTMLDivElement>(null);
  const section = path.split("/").filter(Boolean)[0] ?? "";

  // The shell's mobile menu button carries no test id of its own; add it after render.
  useEffect(() => {
    shellRef.current?.querySelector(".pf-mobile-menu-button")?.setAttribute("data-testid", "nav-menu-button");
  });

  useEffect(() => {
    const titles: Record<string, string> = { volunteers: "Volunteers", shifts: "Shifts", signups: "Sign-ups" };
    document.title = `${titles[section] ?? "Overview"} · Food bank rota`;
  }, [section]);

  return (
    <div ref={shellRef} className="app-root">
      <DashboardShell
        brand={<span className="pf-brand">Food bank rota</span>}
        navigation={
          <div className="pf-sidebar-group">
            <Link to="/" className="pf-sidebar-link" data-testid="nav-home" aria-current={section === "" ? "page" : undefined}>
              Overview
            </Link>
            {NAV.map((n) => (
              <Link
                key={n.path}
                to={`/${n.path}`}
                className="pf-sidebar-link"
                data-testid={`nav-${n.path}`}
                aria-current={section === n.path ? "page" : undefined}
              >
                {n.label}
              </Link>
            ))}
          </div>
        }
        toolbar={
          <div className="app-toolbar">
            <SignIn />
            <ThemeControl />
          </div>
        }
      >
        <PageTransition transitionKey={key.split("?")[0]!}>
          <div className="app-page">{route(path)}</div>
        </PageTransition>
      </DashboardShell>
    </div>
  );
}
