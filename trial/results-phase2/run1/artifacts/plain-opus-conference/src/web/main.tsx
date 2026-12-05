import { StrictMode, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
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
import { queryClient } from "./api.ts";
import { AppTheme, useThemeStore } from "./theme.tsx";
import { linkProps, useLocation } from "./router.tsx";
import { Page } from "./components.tsx";
import { SpeakerDetail, SpeakerForm, SpeakersList } from "./pages/speakers.tsx";
import { RoomDetail, RoomForm, RoomsList } from "./pages/rooms.tsx";
import { SessionDetail, SessionForm, SessionsList } from "./pages/sessions.tsx";
import { ErrorAlert } from "./components.tsx";

const NAV = [
  { path: "speakers", label: "Speakers" },
  { path: "rooms", label: "Rooms" },
  { path: "sessions", label: "Sessions" },
] as const;

function Icon({ d }: { d: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d={d} />
    </svg>
  );
}
const MENU = "M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z";
const MOON = "M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36A5.5 5.5 0 0 1 12.36 3.1 9.3 9.3 0 0 0 12 3z";
const SUN =
  "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v3h-2zm0 19h2v3h-2zM1 11h3v2H1zm19 0h3v2h-3zM4.22 5.64l1.42-1.42 2.12 2.12-1.42 1.42zm12.02 12.02 1.42-1.42 2.12 2.12-1.42 1.42zM4.22 18.36l2.12-2.12 1.42 1.42-2.12 2.12zM16.24 6.34l2.12-2.12 1.42 1.42-2.12 2.12z";

function Shell() {
  const { path } = useLocation();
  const narrow = useMediaQuery("(max-width:767.95px)");
  const [open, setOpen] = useState(false);
  const { mode, toggle } = useThemeStore();
  const section = path.split("/")[1] || "speakers";

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar position="sticky" elevation={0} color="default" sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar sx={{ gap: 1 }}>
          {narrow && (
            <IconButton edge="start" aria-label="Open navigation" data-testid="nav-menu-button" onClick={() => setOpen(true)}>
              <Icon d={MENU} />
            </IconButton>
          )}
          <Typography variant="h6" component="div" sx={{ fontWeight: 700, mr: 3, whiteSpace: "nowrap" }}>
            Conference planner
          </Typography>
          {!narrow && (
            <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5, flexGrow: 1 }}>
              {NAV.map((n) => (
                <Button
                  key={n.path}
                  component="a"
                  data-testid={`nav-${n.path}`}
                  {...linkProps(`/${n.path}`)}
                  color={section === n.path ? "primary" : "inherit"}
                  aria-current={section === n.path ? "page" : undefined}
                  sx={{ fontWeight: section === n.path ? 700 : 500 }}
                >
                  {n.label}
                </Button>
              ))}
            </Box>
          )}
          <Box sx={{ flexGrow: narrow ? 1 : 0 }} />
          <Tooltip title={mode === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
            <IconButton onClick={toggle} aria-label="Toggle theme">
              <Icon d={mode === "dark" ? SUN : MOON} />
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>
      {narrow && (
        <Drawer open={open} onClose={() => setOpen(false)}>
          <Box component="nav" aria-label="Main" sx={{ width: 240 }}>
            <Typography variant="subtitle2" color="text.secondary" sx={{ px: 2, pt: 2, pb: 1 }}>
              Conference planner
            </Typography>
            <List>
              {NAV.map((n) => {
                const lp = linkProps(`/${n.path}`);
                return (
                  <ListItemButton
                    key={n.path}
                    component="a"
                    data-testid={`nav-${n.path}`}
                    href={lp.href}
                    selected={section === n.path}
                    onClick={(e) => {
                      lp.onClick(e as MouseEvent<HTMLAnchorElement>);
                      setOpen(false);
                    }}
                  >
                    <ListItemText primary={n.label} />
                  </ListItemButton>
                );
              })}
            </List>
          </Box>
        </Drawer>
      )}
      <Container component="main" maxWidth="xl" sx={{ py: { xs: 2, sm: 4 } }}>
        <Routes path={path} />
      </Container>
    </Box>
  );
}

function Routes({ path }: { path: string }) {
  const parts = path.split("/").filter(Boolean);
  const [resource = "speakers", id, sub] = parts;
  const pages = {
    speakers: { List: SpeakersList, Detail: SpeakerDetail, Form: SpeakerForm },
    rooms: { List: RoomsList, Detail: RoomDetail, Form: RoomForm },
    sessions: { List: SessionsList, Detail: SessionDetail, Form: SessionForm },
  } as const;
  if (!(resource in pages) || parts.length > 3 || (sub !== undefined && sub !== "edit")) {
    return (
      <Page title="Not found">
        <ErrorAlert testId="home-alert" error={new Error(`There is no page at /ui${path}`)} />
      </Page>
    );
  }
  const { List, Detail, Form } = pages[resource as keyof typeof pages];
  if (!id) return <List key={resource} />;
  if (id === "new") return <Form key={`${resource}-new`} />;
  if (sub === "edit") return <Form key={`${resource}-${id}-edit`} id={id} />;
  return <Detail key={`${resource}-${id}`} id={id} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppTheme>
        <MotionConfig reducedMotion="never">
          <Shell />
        </MotionConfig>
      </AppTheme>
    </QueryClientProvider>
  </StrictMode>,
);
