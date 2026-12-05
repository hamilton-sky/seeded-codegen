import { StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import {
  AppBar,
  Box,
  Button,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { queryClient } from "./api.ts";
import { Link, navigate, useLocation } from "./router.tsx";
import { ROLES, useSession } from "./session.ts";
import { AppThemeProvider, useThemeMode } from "./theme.tsx";
import { PageMotion, PageHeader } from "./ui.tsx";
import {
  PractitionerDetail,
  PractitionerEdit,
  PractitionerList,
  PractitionerNew,
} from "./pages/practitioners.tsx";
import { PatientDetail, PatientEdit, PatientList, PatientNew } from "./pages/patients.tsx";
import {
  AppointmentDetail,
  AppointmentEdit,
  AppointmentList,
  AppointmentNew,
} from "./pages/appointments.tsx";

const NAV = [
  { path: "practitioners", label: "Practitioners" },
  { path: "patients", label: "Patients" },
  { path: "appointments", label: "Appointments" },
] as const;

type Pages = {
  list: () => ReactNode;
  create: () => ReactNode;
  detail: (id: string) => ReactNode;
  edit: (id: string) => ReactNode;
};

const RESOURCES: Record<string, Pages> = {
  practitioners: {
    list: () => <PractitionerList />,
    create: () => <PractitionerNew />,
    detail: (id) => <PractitionerDetail id={id} />,
    edit: (id) => <PractitionerEdit id={id} />,
  },
  patients: {
    list: () => <PatientList />,
    create: () => <PatientNew />,
    detail: (id) => <PatientDetail id={id} />,
    edit: (id) => <PatientEdit id={id} />,
  },
  appointments: {
    list: () => <AppointmentList />,
    create: () => <AppointmentNew />,
    detail: (id) => <AppointmentDetail id={id} />,
    edit: (id) => <AppointmentEdit id={id} />,
  },
};

function route(path: string): { section: string; node: ReactNode } {
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { section: "practitioners", node: RESOURCES.practitioners.list() };
  const pages = RESOURCES[parts[0]];
  if (pages) {
    if (parts.length === 1) return { section: parts[0], node: pages.list() };
    if (parts.length === 2 && parts[1] === "new") return { section: parts[0], node: pages.create() };
    if (parts.length === 2) return { section: parts[0], node: <Keyed k={parts[1]}>{pages.detail(parts[1])}</Keyed> };
    if (parts.length === 3 && parts[2] === "edit") {
      return { section: parts[0], node: <Keyed k={parts[1]}>{pages.edit(parts[1])}</Keyed> };
    }
  }
  return {
    section: "",
    node: (
      <>
        <PageHeader title="Page not found" />
        <Typography>
          There is nothing at this address. <Link to="/">Go to the practitioners</Link>.
        </Typography>
      </>
    ),
  };
}

function Keyed({ children }: { k: string; children: ReactNode }) {
  return <>{children}</>;
}

function SignIn() {
  const { userId, role, signIn, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [newRole, setNewRole] = useState("");
  const openDialog = () => {
    setName(userId ?? "");
    setNewRole(role ?? "reception");
    setOpen(true);
  };
  return (
    <>
      <Button color="inherit" onClick={openDialog} sx={{ whiteSpace: "nowrap" }}>
        {userId ? `${userId}${role ? ` · ${role}` : ""}` : "Sign in"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            signIn(name.trim(), newRole || null);
            setOpen(false);
            void queryClient.invalidateQueries();
          }}
        >
          <DialogTitle>Who is at the desk?</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField id="signin-user" label="User name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <TextField
                id="signin-role"
                label="Role"
                select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </TextField>
            </Stack>
          </DialogContent>
          <DialogActions>
            {userId && (
              <Button
                color="error"
                onClick={() => {
                  signOut();
                  setOpen(false);
                  void queryClient.invalidateQueries();
                }}
              >
                Sign out
              </Button>
            )}
            <Button onClick={() => setOpen(false)}>Close</Button>
            <Button type="submit" variant="contained" disabled={!name.trim()}>
              Sign in
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </>
  );
}

function Shell() {
  const { path } = useLocation();
  const { mode, toggle } = useThemeMode();
  const narrow = useMediaQuery("(max-width:767.95px)", { noSsr: true });
  const [menu, setMenu] = useState(false);
  const { section, node } = route(path);

  const navLink = (n: (typeof NAV)[number], onClick?: () => void) => {
    const active = section === n.path;
    return (
      <Box
        key={n.path}
        component={Link}
        to={`/${n.path}`}
        data-testid={`nav-${n.path}`}
        aria-current={active ? "page" : undefined}
        onClick={onClick}
        sx={{
          color: "inherit",
          textDecoration: "none",
          px: 1.5,
          py: 0.75,
          borderRadius: 2,
          fontWeight: 600,
          opacity: active ? 1 : 0.82,
          bgcolor: active ? "rgba(255,255,255,0.16)" : "transparent",
          transition: "background-color 160ms ease, opacity 160ms ease",
          "&:hover": { bgcolor: "rgba(255,255,255,0.12)", opacity: 1 },
        }}
      >
        {n.label}
      </Box>
    );
  };

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar
        position="sticky"
        elevation={0}
        sx={{
          background:
            mode === "dark"
              ? "linear-gradient(90deg, #0f2a40 0%, #123a52 100%)"
              : "linear-gradient(90deg, #1769aa 0%, #1e88c7 100%)",
          color: "#fff",
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Toolbar sx={{ gap: 1.5 }}>
          {narrow && (
            <IconButton
              color="inherit"
              edge="start"
              aria-label="Open navigation"
              data-testid="nav-menu-button"
              onClick={() => setMenu(true)}
            >
              <Box component="span" aria-hidden sx={{ fontSize: 22, lineHeight: 1 }}>
                ☰
              </Box>
            </IconButton>
          )}
          <Typography
            component={Link}
            to="/"
            variant="h6"
            sx={{ color: "inherit", textDecoration: "none", fontWeight: 700, mr: 2, whiteSpace: "nowrap" }}
          >
            Clinic
          </Typography>
          {!narrow && (
            <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5 }}>
              {NAV.map((n) => navLink(n))}
            </Box>
          )}
          <Box sx={{ flex: 1 }} />
          <Tooltip title={mode === "dark" ? "Light theme" : "Dark theme"}>
            <IconButton color="inherit" aria-label="Toggle theme" onClick={toggle}>
              <Box component="span" aria-hidden sx={{ fontSize: 18, lineHeight: 1 }}>
                {mode === "dark" ? "☀" : "☾"}
              </Box>
            </IconButton>
          </Tooltip>
          <SignIn />
        </Toolbar>
      </AppBar>
      {narrow && (
        <Drawer open={menu} onClose={() => setMenu(false)}>
          <Box component="nav" aria-label="Main" sx={{ width: 240, pt: 2 }}>
            <List>
              {NAV.map((n) => (
                <ListItemButton
                  key={n.path}
                  data-testid={`nav-${n.path}`}
                  selected={section === n.path}
                  href={`/ui/${n.path}`}
                  onClick={(e: React.MouseEvent) => {
                    e.preventDefault();
                    setMenu(false);
                    navigate(`/${n.path}`);
                  }}
                >
                  <ListItemText primary={n.label} />
                </ListItemButton>
              ))}
            </List>
          </Box>
        </Drawer>
      )}
      <Container maxWidth="lg" component="main" sx={{ py: { xs: 2.5, sm: 4 } }}>
        <PageMotion k={path}>{node}</PageMotion>
      </Container>
    </Box>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppThemeProvider>
        <MotionConfig reducedMotion="user">
          <Shell />
        </MotionConfig>
      </AppThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
