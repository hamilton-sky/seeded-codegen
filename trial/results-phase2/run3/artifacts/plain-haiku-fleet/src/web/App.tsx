import { useMemo } from "react";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { AppBar, Alert, Box, Button, Container, Toolbar, Typography } from "@mui/material";
import { QueryClientProvider } from "@tanstack/react-query";
import { motion } from "motion/react";
import { queryClient } from "./queryClient";
import { buildTheme, useThemeStore } from "./theme";
import { linkProps, matchRoute, useLocation, type Route } from "./router";
import { VansListPage } from "./pages/VansList";
import { VanNewPage, VanEditPage } from "./pages/VanForm";
import { VanDetailPage } from "./pages/VanDetail";
import { ReadingsListPage } from "./pages/ReadingsList";
import { ReadingNewPage, ReadingEditPage } from "./pages/ReadingForm";
import { ReadingDetailPage } from "./pages/ReadingDetail";

export function App() {
  const mode = useThemeStore((state) => state.mode);
  const theme = useMemo(() => buildTheme(mode), [mode]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <QueryClientProvider client={queryClient}>
        <Shell />
      </QueryClientProvider>
    </ThemeProvider>
  );
}

function Shell() {
  const { pathname } = useLocation();
  const route = matchRoute(pathname);
  const mode = useThemeStore((state) => state.mode);
  const setMode = useThemeStore((state) => state.setMode);
  const onVans = route.name.startsWith("van");
  const onReadings = route.name.startsWith("reading");

  return (
    <>
      <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar variant="dense" sx={{ gap: 1 }}>
          <Typography variant="subtitle1" component="div" sx={{ fontWeight: 600, mr: 2 }}>
            Fleet mileage log
          </Typography>
          <Button data-testid="nav-vans" color="inherit" component="a" sx={{ opacity: onVans ? 1 : 0.7 }} {...linkProps("/ui/vans")}>
            Vans
          </Button>
          <Button data-testid="nav-readings" color="inherit" component="a" sx={{ opacity: onReadings ? 1 : 0.7 }} {...linkProps("/ui/readings")}>
            Readings
          </Button>
          <Box sx={{ flexGrow: 1 }} />
          <Button
            data-testid="theme-toggle"
            color="inherit"
            onClick={() => setMode(mode === "dark" ? "light" : "dark")}
          >
            {mode === "dark" ? "Light theme" : "Dark theme"}
          </Button>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 2.5 }}>
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
        >
          <PageView route={route} />
        </motion.div>
      </Container>
    </>
  );
}

function PageView({ route }: { route: Route }) {
  switch (route.name) {
    case "vans":
      return <VansListPage />;
    case "vanNew":
      return <VanNewPage />;
    case "vanDetail":
      return <VanDetailPage id={route.id} />;
    case "vanEdit":
      return <VanEditPage id={route.id} />;
    case "readings":
      return <ReadingsListPage />;
    case "readingNew":
      return <ReadingNewPage />;
    case "readingDetail":
      return <ReadingDetailPage id={route.id} />;
    case "readingEdit":
      return <ReadingEditPage id={route.id} />;
    default:
      return <Alert severity="warning">That page does not exist.</Alert>;
  }
}
