import { useState, type ReactNode } from "react";
import { AppBar, Box, Button, Drawer, List, ListItemButton, ListItemText, Toolbar, Typography, useMediaQuery } from "@mui/material";
import { Link as RouterLink, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import { useThemeStore } from "./theme";

const NAV = [
  { path: "vans", label: "Vans" },
  { path: "readings", label: "Readings" },
];

export function Shell({ children }: { children: ReactNode }) {
  const narrow = useMediaQuery("(max-width:767.95px)");
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const mode = useThemeStore((state) => state.mode);
  const toggle = useThemeStore((state) => state.toggle);

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar position="sticky" elevation={0} sx={{ bgcolor: "background.paper", color: "text.primary", borderBottom: 1, borderColor: "divider" }}>
        <Toolbar variant="dense" sx={{ gap: 1 }}>
          <Typography variant="subtitle1" component="div" sx={{ fontWeight: 600, mr: 2 }}>
            Fleet mileage log
          </Typography>
          {narrow ? (
            <Button data-testid="nav-menu-button" color="inherit" onClick={() => setMenuOpen(true)}>
              Menu
            </Button>
          ) : (
            NAV.map((item) => (
              <Button key={item.path} data-testid={`nav-${item.path}`} color="inherit" component={RouterLink} to={`/${item.path}`}>
                {item.label}
              </Button>
            ))
          )}
          <Box sx={{ flexGrow: 1 }} />
          <Button data-testid="theme-toggle" color="inherit" onClick={toggle}>
            {mode === "dark" ? "Light" : "Dark"}
          </Button>
        </Toolbar>
      </AppBar>
      <Drawer anchor="left" open={narrow && menuOpen} onClose={() => setMenuOpen(false)}>
        <List sx={{ width: 220 }}>
          {NAV.map((item) => (
            <ListItemButton
              key={item.path}
              data-testid={`nav-${item.path}`}
              component={RouterLink}
              to={`/${item.path}`}
              onClick={() => setMenuOpen(false)}
            >
              <ListItemText primary={item.label} />
            </ListItemButton>
          ))}
        </List>
      </Drawer>
      <Box component="main" sx={{ p: { xs: 2, md: 3 }, maxWidth: 1200, mx: "auto" }}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          {children}
        </motion.div>
      </Box>
    </Box>
  );
}
