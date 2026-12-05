import { useEffect, useMemo, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ThemeProvider } from "@mui/material/styles";
import {
  AppBar,
  Box,
  Button,
  CssBaseline,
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
  Typography,
  useMediaQuery,
} from "@mui/material";
import { MotionConfig, motion } from "motion/react";
import { navigate, useLocation, useSession, useThemeMode } from "./lib";
import { HomePage } from "./home";
import { DetailPage, FormPage, ListPage } from "./pages";
import { ProposalsListPage } from "./proposals-list";
import { navOrder, resources } from "./resources";
import { makeTheme, serif } from "./ui";

const DRAWER_WIDTH = 236;

function Routes() {
  const { pathname } = useLocation();
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((p) => decodeURIComponent(p));
  if (parts.length === 0) return <HomePage />;
  const res = resources[parts[0]];
  if (!res) return <NotFound />;
  if (parts.length === 1) return res.path === "proposals" ? <ProposalsListPage /> : <ListPage res={res} />;
  if (parts.length === 2 && parts[1] === "new") return <FormPage key={`${res.path}-new`} res={res} />;
  if (parts.length === 2) return <DetailPage key={`${res.path}-${parts[1]}`} res={res} id={parts[1]} />;
  if (parts.length === 3 && parts[2] === "edit") return <FormPage key={`${res.path}-${parts[1]}-edit`} res={res} id={parts[1]} />;
  return <NotFound />;
}

function NotFound() {
  return (
    <Stack spacing={2}>
      <Typography variant="h4" component="h1">
        Page not found
      </Typography>
      <Box>
        <Button onClick={() => navigate("/ui/")}>Go to the dashboard</Button>
      </Box>
    </Stack>
  );
}

function NavList({ onNavigate }: { onNavigate: () => void }) {
  const { pathname } = useLocation();
  const items: { to: string; label: string; testId?: string }[] = [
    { to: "/ui/", label: "Dashboard" },
    ...navOrder.map((p) => ({ to: `/ui/${p}`, label: resources[p].title, testId: `nav-${p}` })),
  ];
  return (
    <List component="nav" aria-label="Main" sx={{ px: 1 }}>
      {items.map((it) => {
        const selected = it.to === "/ui/" ? pathname === "/ui/" || pathname === "/ui" : pathname.startsWith(it.to);
        return (
          <ListItemButton
            key={it.to}
            component="a"
            href={it.to}
            data-testid={it.testId}
            selected={selected}
            sx={{ borderRadius: 2, mb: 0.5 }}
            onClick={(e: MouseEvent<HTMLElement>) => {
              e.preventDefault();
              navigate(it.to);
              onNavigate();
            }}
          >
            <ListItemText primary={it.label} />
          </ListItemButton>
        );
      })}
    </List>
  );
}

function SessionControl() {
  const qc = useQueryClient();
  const { userId, role, signIn } = useSession();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(userId);
  const [newRole, setNewRole] = useState(role);
  const apply = (u: string, r: string) => {
    signIn(u, r);
    setOpen(false);
    void qc.invalidateQueries();
  };
  return (
    <>
      <Button
        color="inherit"
        onClick={() => {
          setName(userId);
          setNewRole(role);
          setOpen(true);
        }}
      >
        {userId ? `${userId}${role ? ` · ${role}` : ""}` : "Sign in"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontFamily: serif }}>Who are you?</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField id="session-user" label="User name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <TextField
              select
              id="session-role"
              label="Role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            >
              <option value="">Applicant (no role)</option>
              <option value="chair">Panel chair</option>
              <option value="reviewer">Reviewer</option>
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          {userId && <Button onClick={() => apply("", "")}>Sign out</Button>}
          <Button variant="contained" onClick={() => apply(name.trim(), newRole)}>
            Sign in
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function AnimatedPage({ children }: { children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

function Shell() {
  const narrow = useMediaQuery("(max-width:767.95px)", { noSsr: true });
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { mode, toggle } = useThemeMode();
  const nav = <NavList onNavigate={() => setOpen(false)} />;
  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper", zIndex: 1201 }}
      >
        <Toolbar sx={{ gap: 1 }}>
          {narrow && (
            <IconButton data-testid="nav-menu-button" aria-label="Open navigation" edge="start" onClick={() => setOpen(true)}>
              <span aria-hidden="true" style={{ fontSize: 22, lineHeight: 1 }}>
                ☰
              </span>
            </IconButton>
          )}
          <Typography variant="h6" component="div" sx={{ flexGrow: 1, fontFamily: serif, fontWeight: 600 }}>
            Grant review panel
          </Typography>
          <Button color="inherit" onClick={toggle} aria-label={`Switch to ${mode === "light" ? "dark" : "light"} theme`}>
            {mode === "light" ? "Dark" : "Light"}
          </Button>
          <SessionControl />
        </Toolbar>
      </AppBar>
      {narrow ? (
        <Drawer variant="temporary" open={open} onClose={() => setOpen(false)}>
          <Box sx={{ width: DRAWER_WIDTH, pt: 2 }}>{nav}</Box>
        </Drawer>
      ) : (
        <Drawer
          variant="permanent"
          sx={{
            width: DRAWER_WIDTH,
            flexShrink: 0,
            "& .MuiDrawer-paper": { width: DRAWER_WIDTH, boxSizing: "border-box", bgcolor: "background.default" },
          }}
        >
          <Toolbar />
          <Box sx={{ pt: 2 }}>{nav}</Box>
        </Drawer>
      )}
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, md: 4 } }}>
        <Toolbar />
        <Box sx={{ maxWidth: 1200, mx: "auto" }}>
          <AnimatedPage key={pathname}>
            <Routes />
          </AnimatedPage>
        </Box>
      </Box>
    </Box>
  );
}

export function App() {
  const mode = useThemeMode((s) => s.mode);
  const theme = useMemo(() => makeTheme(mode), [mode]);
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    try {
      localStorage.setItem("panel-frame-theme", mode);
    } catch {
      /* storage unavailable */
    }
  }, [mode]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <MotionConfig reducedMotion="user">
        <Shell />
      </MotionConfig>
    </ThemeProvider>
  );
}
