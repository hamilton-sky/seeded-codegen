import { AppBar, Box, Button, Container, IconButton, Toolbar, Typography } from "@mui/material";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Link, Route, Routes, useLocation } from "react-router";
import { DetailPage } from "./DetailPage";
import { FormPage } from "./FormPage";
import { ListPage } from "./ListPage";
import { ROOMS, RESOURCES, SESSIONS, SPEAKERS, type Resource } from "./config";
import { useMode } from "./theme";

function Animated({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <motion.div
      key={pathname}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

function resourceRoutes(res: Resource) {
  return [
    <Route key={`${res.path}-list`} path={`/${res.path}`} element={<Animated><ListPage res={res} /></Animated>} />,
    <Route key={`${res.path}-new`} path={`/${res.path}/new`} element={<Animated><FormPage res={res} mode="create" /></Animated>} />,
    <Route key={`${res.path}-detail`} path={`/${res.path}/:id`} element={<Animated><DetailPage res={res} /></Animated>} />,
    <Route key={`${res.path}-edit`} path={`/${res.path}/:id/edit`} element={<Animated><FormPage res={res} mode="edit" /></Animated>} />,
  ];
}

export function App() {
  const { mode, toggle } = useMode();

  return (
    <Box sx={{ minHeight: "100vh" }}>
      <AppBar position="static" color="primary" enableColorOnDark>
        <Toolbar sx={{ gap: 1, flexWrap: "wrap" }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            Conference planner
          </Typography>
          {RESOURCES.map((r) => (
            <Button key={r.path} color="inherit" data-testid={`nav-${r.path}`} component={Link} to={`/${r.path}`}>
              {r.title}
            </Button>
          ))}
          <IconButton color="inherit" aria-label="Toggle theme" onClick={toggle}>
            {mode === "light" ? "☾" : "☀"}
          </IconButton>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <Routes>
          <Route index element={<Animated><ListPage res={SPEAKERS} /></Animated>} />
          {resourceRoutes(SPEAKERS)}
          {resourceRoutes(ROOMS)}
          {resourceRoutes(SESSIONS)}
          <Route path="*" element={<Typography>Page not found.</Typography>} />
        </Routes>
      </Container>
    </Box>
  );
}
