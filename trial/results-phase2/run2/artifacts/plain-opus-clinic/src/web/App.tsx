import { useState, type FormEvent } from "react";
import { MotionConfig } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { currentUser, ROLE_KEY, USER_KEY } from "./lib/api.ts";
import { Link, useLocation } from "./lib/router.tsx";
import { useThemeMode } from "./lib/theme.ts";
import { DetailPage, EditPage, NewPage, SimpleListPage } from "./components/crud.tsx";
import { Page } from "./components/ui.tsx";
import { patientsResource, practitionersResource } from "./pages/people.tsx";
import { AppointmentDetail, AppointmentsList, useAppointmentResource } from "./pages/appointments.tsx";

const NAV = [
  { path: "practitioners", label: "Practitioners" },
  { path: "patients", label: "Patients" },
  { path: "appointments", label: "Appointments" },
];

function Routes() {
  const { path } = useLocation();
  const appointments = useAppointmentResource();
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const [resource = "practitioners", id, sub] = parts;
  const key = path;

  if (parts.length > 3 || (sub !== undefined && sub !== "edit")) return <NotFound />;
  if (resource === "practitioners" || resource === "patients") {
    const r = resource === "practitioners" ? practitionersResource : patientsResource;
    if (id === undefined) return <SimpleListPage key={key} r={r as never} />;
    if (id === "new" && sub === undefined) return <NewPage key={key} r={r as never} />;
    if (sub === "edit") return <EditPage key={key} r={r as never} id={id} />;
    return <DetailPage key={key} r={r as never} id={id} />;
  }
  if (resource === "appointments") {
    if (id === undefined) return <AppointmentsList />;
    if (id === "new" && sub === undefined) return <NewPage key={key} r={appointments} />;
    if (sub === "edit") return <EditPage key={key} r={appointments} id={id} />;
    return <AppointmentDetail key={key} id={id} />;
  }
  return <NotFound />;
}

function NotFound() {
  return (
    <Page title="Not found">
      <Typography sx={{ mb: 2 }}>There is no page here.</Typography>
      <Button component={Link} to="/" variant="outlined">
        Go to the start
      </Button>
    </Page>
  );
}

const ROLES = ["reception", "practitioner", "manager"];

function SignIn() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState(currentUser());
  const [name, setName] = useState("");
  const [role, setRole] = useState("");

  function openDialog() {
    const now = currentUser();
    setName(now.userId ?? "");
    setRole(now.role ?? "");
    setOpen(true);
  }
  function save(userId: string | null, userRole: string | null) {
    try {
      if (userId) localStorage.setItem(USER_KEY, userId);
      else localStorage.removeItem(USER_KEY);
      if (userId && userRole) localStorage.setItem(ROLE_KEY, userRole);
      else localStorage.removeItem(ROLE_KEY);
    } catch {
      /* storage unavailable */
    }
    setWho(currentUser());
    setOpen(false);
    void qc.resetQueries();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    save(name.trim() || null, role || null);
  }

  return (
    <>
      <Button color="inherit" onClick={openDialog} sx={{ whiteSpace: "nowrap" }}>
        {who.userId ? `${who.userId}${who.role ? ` · ${who.role}` : ""}` : "Sign in"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={submit}>
          <DialogTitle>Who is at the desk?</DialogTitle>
          <DialogContent>
            <Stack sx={{ gap: 2, pt: 1 }}>
              <TextField id="signin-user" label="User name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <TextField
                id="signin-role"
                label="Role"
                select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
              >
                <option value="">(none)</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </TextField>
            </Stack>
          </DialogContent>
          <DialogActions>
            {who.userId ? <Button onClick={() => save(null, null)}>Sign out</Button> : null}
            <Button type="submit" variant="contained">
              Sign in
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </>
  );
}

function ThemeToggle() {
  const { mode, toggle } = useThemeMode();
  return (
    <Tooltip title={mode === "dark" ? "Light theme" : "Dark theme"}>
      <IconButton color="inherit" onClick={toggle} aria-label="Switch theme">
        <Box component="span" aria-hidden sx={{ fontSize: 18, lineHeight: 1 }}>
          {mode === "dark" ? "☀" : "☾"}
        </Box>
      </IconButton>
    </Tooltip>
  );
}

function Shell() {
  const { path } = useLocation();
  const wide = useMediaQuery("(min-width:768px)", { noSsr: true });
  const [menu, setMenu] = useState(false);
  const current = path.split("/")[1] || "practitioners";

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", color: "text.primary" }}>
      <AppBar position="sticky" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar sx={{ gap: 1 }}>
          {!wide ? (
            <IconButton color="inherit" edge="start" aria-label="Open navigation" data-testid="nav-menu-button" onClick={() => setMenu(true)}>
              <Box component="svg" viewBox="0 0 24 24" sx={{ width: 24, height: 24, fill: "currentColor" }}>
                <path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z" />
              </Box>
            </IconButton>
          ) : null}
          <Typography component={Link} to="/" variant="h6" sx={{ color: "inherit", textDecoration: "none", fontWeight: 700, mr: 2 }}>
            Clinic desk
          </Typography>
          {wide ? (
            <Stack component="nav" direction="row" aria-label="Main" sx={{ gap: 0.5, flexGrow: 1 }}>
              {NAV.map((n) => (
                <Button
                  key={n.path}
                  color="inherit"
                  component={Link}
                  to={`/${n.path}`}
                  data-testid={`nav-${n.path}`}
                  aria-current={current === n.path ? "page" : undefined}
                  sx={{ opacity: current === n.path ? 1 : 0.8, bgcolor: current === n.path ? "rgba(255,255,255,0.14)" : "transparent" }}
                >
                  {n.label}
                </Button>
              ))}
            </Stack>
          ) : (
            <Box sx={{ flexGrow: 1 }} />
          )}
          <SignIn />
          <ThemeToggle />
        </Toolbar>
      </AppBar>
      {!wide ? (
        <Drawer open={menu} onClose={() => setMenu(false)}>
          <List component="nav" aria-label="Main" sx={{ width: 240, pt: 2 }}>
            {NAV.map((n) => (
              <ListItemButton
                key={n.path}
                component={Link}
                to={`/${n.path}`}
                data-testid={`nav-${n.path}`}
                selected={current === n.path}
                onClick={() => setMenu(false)}
              >
                {n.label}
              </ListItemButton>
            ))}
          </List>
        </Drawer>
      ) : null}
      <Container component="main" maxWidth="lg" sx={{ py: { xs: 2, sm: 4 } }}>
        <Routes />
      </Container>
    </Box>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <Shell />
    </MotionConfig>
  );
}
