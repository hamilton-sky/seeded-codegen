import { StrictMode, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { AnimatePresence, motion } from "motion/react";
import { ApiError } from "./api";
import { ErrorAlert } from "./components";
import { onLinkClick, useLocationKey, useRoute } from "./router";
import { VanDetail, VanForm, VansList } from "./vans";
import { ReadingDetail, ReadingForm, ReadingsList } from "./readings";

type Mode = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

function initialMode(): Mode {
  const d = document.documentElement.dataset.theme;
  if (d === "light" || d === "dark") return d;
  try {
    const s = localStorage.getItem(THEME_KEY);
    if (s === "light" || s === "dark") return s;
  } catch {
    /* storage unavailable */
  }
  return "dark";
}

const useThemeStore = create<{ mode: Mode; toggle: () => void }>((set) => ({
  mode: initialMode(),
  toggle: () =>
    set((s) => {
      const mode: Mode = s.mode === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_KEY, mode);
      } catch {
        /* storage unavailable */
      }
      return { mode };
    }),
}));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
  },
});

function makeTheme(mode: Mode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#5fb8a6" : "#1f7a68" },
      secondary: { main: dark ? "#e0a75e" : "#a8641b" },
      background: dark ? { default: "#0f1416", paper: "#161d20" } : { default: "#f5f7f8", paper: "#ffffff" },
      divider: dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.1)",
    },
    shape: { borderRadius: 8 },
    spacing: 7,
    typography: {
      fontSize: 13,
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiButton: { defaultProps: { size: "small", disableElevation: true } },
      MuiTextField: { defaultProps: { size: "small" } },
      MuiTable: { defaultProps: { size: "small" } },
      MuiTableCell: {
        styleOverrides: {
          head: { fontWeight: 600, whiteSpace: "nowrap", color: dark ? "#a9b8b3" : "#44514d" },
        },
      },
      MuiTableRow: { styleOverrides: { root: { transition: "background-color 120ms ease" } } },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    },
  });
}

function NotFound() {
  return <ErrorAlert testId="vans-alert" message="There is no such page." />;
}

function Routes() {
  const { segments } = useRoute();
  const [res, id, sub] = segments;
  if (segments.length === 0) return <VansList />;
  if (res === "vans") {
    if (!id) return <VansList />;
    if (id === "new" && !sub) return <VanForm />;
    if (sub === "edit" && segments.length === 3) return <VanForm id={id} />;
    if (!sub) return <VanDetail id={id} />;
  }
  if (res === "readings") {
    if (!id) return <ReadingsList />;
    if (id === "new" && !sub) return <ReadingForm />;
    if (sub === "edit" && segments.length === 3) return <ReadingForm id={id} />;
    if (!sub) return <ReadingDetail id={id} />;
  }
  return <NotFound />;
}

function NavButton({ path, label, active }: { path: string; label: string; active: boolean }) {
  return (
    <Button
      href={`/ui/${path}`}
      onClick={onLinkClick(`/ui/${path}`)}
      data-testid={`nav-${path}`}
      color="inherit"
      aria-current={active ? "page" : undefined}
      sx={{
        opacity: active ? 1 : 0.7,
        borderBottom: 2,
        borderColor: active ? "primary.main" : "transparent",
        borderRadius: 0,
        transition: "opacity 150ms, border-color 150ms",
        "&:hover": { opacity: 1 },
      }}
    >
      {label}
    </Button>
  );
}

function Shell() {
  const mode = useThemeStore((s) => s.mode);
  const toggle = useThemeStore((s) => s.toggle);
  const theme = useMemo(() => makeTheme(mode), [mode]);
  const { segments } = useRoute();
  const pageKey = useLocationKey().split("?")[0];
  const section = segments[0] ?? "vans";

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    document.documentElement.style.background = "";
  }, [mode]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppBar position="sticky" color="default" elevation={0} sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar variant="dense" sx={{ gap: 1 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mr: 2, letterSpacing: 0.3 }}>
            Fleet log
          </Typography>
          <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5, flex: 1 }}>
            <NavButton path="vans" label="Vans" active={section === "vans"} />
            <NavButton path="readings" label="Readings" active={section === "readings"} />
          </Box>
          <Tooltip title={mode === "dark" ? "Light theme" : "Dark theme"}>
            <IconButton onClick={toggle} size="small" aria-label="Toggle theme">
              <span aria-hidden style={{ fontSize: 16, lineHeight: 1 }}>
                {mode === "dark" ? "☀" : "☾"}
              </span>
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.main
            key={pageKey}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
          >
            <Routes />
          </motion.main>
        </AnimatePresence>
      </Container>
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
