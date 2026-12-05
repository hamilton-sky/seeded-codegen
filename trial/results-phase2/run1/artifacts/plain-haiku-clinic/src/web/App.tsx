import { useEffect, useMemo } from "react";
import { BrowserRouter, Link as RouterLink, Outlet, Route, Routes, useLocation } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@mui/material/styles";
import { Alert, AppBar, Box, Button, Container, CssBaseline, Toolbar, Typography } from "@mui/material";
import { motion } from "motion/react";
import { queryClient } from "./api.ts";
import { SelectInput, TextInput } from "./controls.tsx";
import { ResourceDetail } from "./ResourceDetail.tsx";
import { ResourceForm } from "./ResourceForm.tsx";
import { ResourceList } from "./ResourceList.tsx";
import { appointmentsConfig, patientsConfig, practitionersConfig, type ResourceConfig } from "./resources.ts";
import { useSession } from "./session.ts";
import { oceanTheme, useThemeMode } from "./theme.ts";

const NAV = [practitionersConfig, patientsConfig, appointmentsConfig];

function resourceRoutes(config: ResourceConfig) {
  return (
    <Route path={config.path}>
      <Route index element={<ResourceList key={config.path} config={config} />} />
      <Route path="new" element={<ResourceForm config={config} mode="create" />} />
      <Route path=":id" element={<ResourceDetail config={config} />} />
      <Route path=":id/edit" element={<ResourceForm config={config} mode="edit" />} />
    </Route>
  );
}

function Shell() {
  const location = useLocation();
  const mode = useThemeMode((s) => s.mode);
  const toggle = useThemeMode((s) => s.toggle);
  const userId = useSession((s) => s.userId);
  const role = useSession((s) => s.role);
  const setUserId = useSession((s) => s.setUserId);
  const setRole = useSession((s) => s.setRole);

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar position="static" elevation={0}>
        <Toolbar sx={{ gap: 1, flexWrap: "wrap" }}>
          <Typography variant="h6" sx={{ flexGrow: 1, fontWeight: 600 }}>
            Clinic desk
          </Typography>
          {NAV.map((n) => (
            <Button key={n.path} color="inherit" component={RouterLink} to={`/${n.path}`} data-testid={`nav-${n.path}`}>
              {n.title}
            </Button>
          ))}
          <Button color="inherit" data-testid="theme-toggle" onClick={toggle}>
            {mode === "dark" ? "Light theme" : "Dark theme"}
          </Button>
        </Toolbar>
        <Toolbar variant="dense" sx={{ gap: 1, flexWrap: "wrap", bgcolor: "primary.dark" }}>
          <Typography variant="body2" sx={{ mr: 1 }}>
            Signed in as
          </Typography>
          <TextInput
            aria-label="Signed in as"
            data-testid="session-user-id"
            placeholder="user name"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            style={{ width: 180 }}
          />
          <SelectInput
            aria-label="Role"
            data-testid="session-user-role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            style={{ width: 180 }}
          >
            <option value="">No role</option>
            <option value="reception">reception</option>
            <option value="practitioner">practitioner</option>
            <option value="manager">manager</option>
          </SelectInput>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
        >
          <Outlet />
        </motion.div>
      </Container>
    </Box>
  );
}

export default function App() {
  const mode = useThemeMode((s) => s.mode);
  const theme = useMemo(() => oceanTheme(mode), [mode]);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
  }, [mode]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <QueryClientProvider client={queryClient}>
        <BrowserRouter basename="/ui">
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<ResourceList key={practitionersConfig.path} config={practitionersConfig} />} />
              {NAV.map((config) => resourceRoutes(config))}
              <Route
                path="*"
                element={
                  <Alert severity="error" data-testid="not-found">
                    That page does not exist.
                  </Alert>
                }
              />
            </Route>
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
