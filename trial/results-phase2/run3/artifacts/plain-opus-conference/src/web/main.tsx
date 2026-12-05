import { StrictMode, useMemo } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import CssBaseline from "@mui/material/CssBaseline";
import GlobalStyles from "@mui/material/GlobalStyles";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { MotionConfig } from "motion/react";
import { queryClient } from "./api.ts";
import { PageTransition } from "./components.tsx";
import { linkHandler, useLocation } from "./router.tsx";
import { useThemeStore } from "./stores.ts";
import { RoomDetail, RoomForm, RoomsList } from "./pages/rooms.tsx";
import { SessionDetail, SessionForm, SessionsList } from "./pages/sessions.tsx";
import { SpeakerDetail, SpeakerForm, SpeakersList } from "./pages/speakers.tsx";

const NAV = [
  { path: "speakers", label: "Speakers" },
  { path: "rooms", label: "Rooms" },
  { path: "sessions", label: "Sessions" },
];

function Routes() {
  const { pathname } = useLocation();
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [resource = "speakers", id, sub] = parts;
  let page: ReactNode = null;
  const lists: Record<string, () => ReactNode> = {
    speakers: () => <SpeakersList />,
    rooms: () => <RoomsList />,
    sessions: () => <SessionsList />,
  };
  if (!lists[resource] || parts.length > 3 || (sub && sub !== "edit")) {
    page = (
      <Typography variant="h5" component="h1">
        Page not found
      </Typography>
    );
  } else if (!id) {
    page = lists[resource]();
  } else if (id === "new" && !sub) {
    page = resource === "speakers" ? <SpeakerForm /> : resource === "rooms" ? <RoomForm /> : <SessionForm />;
  } else if (sub === "edit") {
    page =
      resource === "speakers" ? <SpeakerForm id={id} /> : resource === "rooms" ? <RoomForm id={id} /> : <SessionForm id={id} />;
  } else {
    page =
      resource === "speakers" ? <SpeakerDetail id={id} /> : resource === "rooms" ? <RoomDetail id={id} /> : <SessionDetail id={id} />;
  }
  return (
    <PageTransition id={pathname} key={pathname}>
      {page}
    </PageTransition>
  );
}

function Shell() {
  const mode = useThemeStore((s) => s.mode);
  const toggle = useThemeStore((s) => s.toggle);
  const { pathname } = useLocation();
  const theme = useMemo(() => createTheme({ palette: { mode } }), [mode]);
  const current = pathname.replace(/^\/ui\/?/, "").split("/")[0] || "speakers";
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline enableColorScheme />
      <GlobalStyles
        styles={{
          ".native-label": {
            display: "block",
            fontSize: "0.85rem",
            marginBottom: 4,
            color: theme.palette.text.secondary,
            fontFamily: theme.typography.fontFamily,
          },
          ".native-select": {
            width: "100%",
            padding: "10px 12px",
            font: "inherit",
            fontFamily: theme.typography.fontFamily,
            color: theme.palette.text.primary,
            backgroundColor: theme.palette.background.paper,
            border: `1px solid ${theme.palette.divider}`,
            borderRadius: theme.shape.borderRadius,
            transition: "border-color 150ms ease, box-shadow 150ms ease",
          },
          ".native-select:focus": {
            outline: "none",
            borderColor: theme.palette.primary.main,
            boxShadow: `0 0 0 2px ${theme.palette.primary.main}40`,
          },
          ".native-select[aria-invalid='true']": { borderColor: theme.palette.error.main },
          ".confirm-dialog": {
            border: "none",
            borderRadius: 12,
            padding: 0,
            maxWidth: 440,
            width: "calc(100% - 32px)",
            backgroundColor: theme.palette.background.paper,
            color: theme.palette.text.primary,
            boxShadow: theme.shadows[24],
          },
          ".confirm-dialog::backdrop": { backgroundColor: "rgba(0,0,0,0.5)" },
          ".confirm-dialog[open]": { animation: "dialog-in 180ms ease-out" },
          "@keyframes dialog-in": {
            from: { opacity: 0, transform: "translateY(8px) scale(0.98)" },
            to: { opacity: 1, transform: "none" },
          },
        }}
      />
      <MotionConfig reducedMotion="never">
        <AppBar position="sticky" color="primary" enableColorOnDark>
          <Toolbar sx={{ gap: 1, flexWrap: "wrap" }}>
            <Typography variant="h6" component="div" sx={{ mr: 2, display: { xs: "none", sm: "block" } }}>
              Conference planner
            </Typography>
            <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5, flexGrow: 1, flexWrap: "wrap" }}>
              {NAV.map((n) => (
                <Button
                  key={n.path}
                  href={`/ui/${n.path}`}
                  onClick={linkHandler(`/ui/${n.path}`)}
                  data-testid={`nav-${n.path}`}
                  color="inherit"
                  aria-current={current === n.path ? "page" : undefined}
                  sx={{ borderBottom: 2, borderColor: current === n.path ? "currentColor" : "transparent", borderRadius: 0 }}
                >
                  {n.label}
                </Button>
              ))}
            </Box>
            <Button color="inherit" onClick={toggle} aria-label="Toggle dark mode">
              {mode === "dark" ? "Light mode" : "Dark mode"}
            </Button>
          </Toolbar>
        </AppBar>
        <Container maxWidth="lg" sx={{ py: { xs: 2, sm: 4 } }}>
          <Routes />
        </Container>
      </MotionConfig>
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  </StrictMode>,
);
