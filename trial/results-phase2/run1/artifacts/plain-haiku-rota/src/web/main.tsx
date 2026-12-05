import { StrictMode, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, NavLink, Route, Routes, useLocation } from "react-router";
import {
  Button,
  Checkbox,
  MotionProvider,
  PageHeader,
  PageTransition,
  TextField,
  ThemeControl,
  ThemeProvider,
} from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./styles.css";
import { queryClient, refreshAll, useSession } from "./api.ts";
import { Home } from "./home.tsx";
import { VolunteerDetail, VolunteerForm, VolunteerList } from "./volunteers.tsx";
import { ShiftDetail, ShiftForm, ShiftList } from "./shifts.tsx";
import { SignupDetail, SignupForm, SignupList } from "./signups.tsx";

/** Who the UI acts as. It sets the x-user-id and x-user-role headers the API reads. */
function SessionPanel() {
  const session = useSession();
  const [name, setName] = useState(session.userId);
  const [coordinator, setCoordinator] = useState(session.coordinator);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    session.save(name, coordinator);
    void refreshAll();
  }

  return (
    <form className="session" aria-label="Who is signed in" data-testid="session-form" onSubmit={submit}>
      <TextField
        label="Signed in as"
        id="session-user-id"
        data-testid="session-user-id"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Checkbox
        label="Coordinator"
        id="session-coordinator"
        data-testid="session-coordinator"
        checked={coordinator}
        onChange={(e) => setCoordinator(e.target.checked)}
      />
      <Button type="submit" variant="secondary" data-testid="session-save">
        Use this name
      </Button>
    </form>
  );
}

function NotFound() {
  return <PageHeader title="Not found" description="There is no page at this address." />;
}

function App() {
  const location = useLocation();
  return (
    <div className="app">
      <header className="app-header">
        <strong className="app-title">Food bank rota</strong>
        <nav className="app-nav" aria-label="Main">
          <NavLink to="/" end data-testid="nav-home">
            Dashboard
          </NavLink>
          <NavLink to="/volunteers" data-testid="nav-volunteers">
            Volunteers
          </NavLink>
          <NavLink to="/shifts" data-testid="nav-shifts">
            Shifts
          </NavLink>
          <NavLink to="/signups" data-testid="nav-signups">
            Sign-ups
          </NavLink>
        </nav>
        <SessionPanel />
        <ThemeControl />
      </header>
      <main className="app-main">
        <PageTransition transitionKey={location.pathname}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/volunteers" element={<VolunteerList />} />
            <Route path="/volunteers/new" element={<VolunteerForm />} />
            <Route path="/volunteers/:id" element={<VolunteerDetail />} />
            <Route path="/volunteers/:id/edit" element={<VolunteerForm />} />
            <Route path="/shifts" element={<ShiftList />} />
            <Route path="/shifts/new" element={<ShiftForm />} />
            <Route path="/shifts/:id" element={<ShiftDetail />} />
            <Route path="/shifts/:id/edit" element={<ShiftForm />} />
            <Route path="/signups" element={<SignupList />} />
            <Route path="/signups/new" element={<SignupForm />} />
            <Route path="/signups/:id" element={<SignupDetail />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </PageTransition>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <MotionProvider level="subtle">
        <QueryClientProvider client={queryClient}>
          <BrowserRouter basename="/ui">
            <App />
          </BrowserRouter>
        </QueryClientProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);
