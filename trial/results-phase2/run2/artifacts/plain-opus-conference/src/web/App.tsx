import {
  AppBar,
  Box,
  Button,
  Container,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { create } from "zustand";
import { Link, match, useLocation } from "./router.tsx";
import { ErrorAlert, Page } from "./components.tsx";
import { SpeakerDetail, SpeakerForm, SpeakerList } from "./pages/speakers.tsx";
import { RoomDetail, RoomForm, RoomList } from "./pages/rooms.tsx";
import { SessionDetail, SessionForm, SessionList } from "./pages/sessions.tsx";

const NAV = [
  { path: "speakers", label: "Speakers" },
  { path: "rooms", label: "Rooms" },
  { path: "sessions", label: "Sessions" },
];

const useNavStore = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

function MenuIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z" />
    </svg>
  );
}

function ModeIcon({ mode }: { mode: "light" | "dark" }) {
  return mode === "dark" ? (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v3h-2zm0 19h2v3h-2zM3.5 4.9l1.4-1.4 2.1 2.1-1.4 1.4zm12.9 12.9 1.4-1.4 2.1 2.1-1.4 1.4zM1 11h3v2H1zm19 0h3v2h-3zM3.5 19.1l2.1-2.1 1.4 1.4-2.1 2.1zM16.4 6.2l2.1-2.1 1.4 1.4-2.1 2.1z" />
    </svg>
  ) : (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M12.3 2a10 10 0 1 0 9.7 12.4A8 8 0 0 1 12.3 2z" />
    </svg>
  );
}

function routeTo(path: string) {
  if (path === "/") return <SpeakerList />;
  const table: [string, (p: Record<string, string>) => React.ReactNode][] = [
    ["/speakers", () => <SpeakerList />],
    ["/speakers/new", () => <SpeakerForm />],
    ["/speakers/:id", (p) => <SpeakerDetail id={p.id} />],
    ["/speakers/:id/edit", (p) => <SpeakerForm id={p.id} />],
    ["/rooms", () => <RoomList />],
    ["/rooms/new", () => <RoomForm />],
    ["/rooms/:id", (p) => <RoomDetail id={p.id} />],
    ["/rooms/:id/edit", (p) => <RoomForm id={p.id} />],
    ["/sessions", () => <SessionList />],
    ["/sessions/new", () => <SessionForm />],
    ["/sessions/:id", (p) => <SessionDetail id={p.id} />],
    ["/sessions/:id/edit", (p) => <SessionForm id={p.id} />],
  ];
  for (const [pattern, render] of table) {
    const params = match(pattern, path);
    if (params) return render(params);
  }
  return (
    <Page title="Not found">
      <ErrorAlert testId="home-alert" message={`There is no page at /ui${path}`} />
    </Page>
  );
}

export function App({ mode, onToggleMode }: { mode: "light" | "dark"; onToggleMode: () => void }) {
  const { path } = useLocation();
  const narrow = useMediaQuery("(max-width:767.98px)", { noSsr: true });
  const { open, setOpen } = useNavStore();
  const section = path === "/" ? "speakers" : path.split("/")[1];

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar position="sticky" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }} color="default">
        <Toolbar sx={{ gap: 1 }}>
          {narrow ? (
            <IconButton edge="start" aria-label="Open navigation" data-testid="nav-menu-button" onClick={() => setOpen(true)}>
              <MenuIcon />
            </IconButton>
          ) : null}
          <Typography variant="h6" component="div" sx={{ fontWeight: 700, mr: 3, whiteSpace: "nowrap" }}>
            Conference planner
          </Typography>
          {!narrow ? (
            <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5 }}>
              {NAV.map((n) => (
                <Button
                  key={n.path}
                  component={Link}
                  to={`/${n.path}`}
                  data-testid={`nav-${n.path}`}
                  color={section === n.path ? "primary" : "inherit"}
                  aria-current={section === n.path ? "page" : undefined}
                  sx={{ fontWeight: section === n.path ? 700 : 500 }}
                >
                  {n.label}
                </Button>
              ))}
            </Box>
          ) : null}
          <Box sx={{ flexGrow: 1 }} />
          <Tooltip title={mode === "dark" ? "Use light theme" : "Use dark theme"}>
            <IconButton aria-label="Toggle theme" onClick={onToggleMode}>
              <ModeIcon mode={mode} />
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>
      {narrow ? (
        <Drawer open={open} onClose={() => setOpen(false)}>
          <Box component="nav" aria-label="Main" sx={{ width: 240 }}>
            <Typography variant="subtitle2" sx={{ p: 2, color: "text.secondary" }}>
              Conference planner
            </Typography>
            <List>
              {NAV.map((n) => (
                <ListItemButton
                  key={n.path}
                  component={Link}
                  to={`/${n.path}`}
                  data-testid={`nav-${n.path}`}
                  selected={section === n.path}
                  onClick={() => setOpen(false)}
                >
                  <ListItemText primary={n.label} />
                </ListItemButton>
              ))}
            </List>
          </Box>
        </Drawer>
      ) : null}
      <Container component="main" maxWidth="lg" sx={{ py: { xs: 3, sm: 4 } }} key={path}>
        {routeTo(path)}
      </Container>
    </Box>
  );
}
