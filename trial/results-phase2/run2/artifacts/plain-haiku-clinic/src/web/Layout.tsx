import { AppBar, Box, Button, MenuItem, Select, TextField, Toolbar, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { inputProps } from "./common.ts";
import { RESOURCES } from "./resources.ts";
import { navigate } from "./router.ts";
import { useSession } from "./session.ts";
import { useThemeMode } from "./themeMode.tsx";

// The app bar: the links to each resource, who is signed in, and the theme switch.
export function Layout({ children }: { children: ReactNode }) {
  const user = useSession();
  const { mode, toggle } = useThemeMode();

  return (
    <>
      <AppBar position="sticky" color="primary" elevation={0}>
        <Toolbar sx={{ gap: 1.5, flexWrap: "wrap", py: 1 }}>
          <Typography variant="h6" sx={{ mr: 2 }}>
            Clinic desk
          </Typography>
          {RESOURCES.map((r) => (
            <Button
              key={r.path}
              color="inherit"
              data-testid={`nav-${r.path}`}
              onClick={() => navigate(`/ui/${r.path}`)}
            >
              {r.title}
            </Button>
          ))}
          <Box sx={{ flexGrow: 1 }} />
          <TextField
            size="small"
            label="User name"
            value={user.userId}
            onChange={(e) => user.setUserId(e.target.value)}
            sx={{ width: 170, bgcolor: "background.paper", borderRadius: 1 }}
            slotProps={{ htmlInput: inputProps("signin-user") }}
          />
          <Select
            size="small"
            value={user.role}
            displayEmpty
            onChange={(e) => user.setRole(e.target.value)}
            sx={{ minWidth: 150, bgcolor: "background.paper" }}
          >
            <MenuItem value="">No role</MenuItem>
            <MenuItem value="reception">Reception</MenuItem>
            <MenuItem value="practitioner">Practitioner</MenuItem>
            <MenuItem value="manager">Manager</MenuItem>
          </Select>
          <Button color="inherit" data-testid="theme-toggle" onClick={toggle}>
            {mode === "light" ? "Dark mode" : "Light mode"}
          </Button>
        </Toolbar>
      </AppBar>
      <Box component="main" sx={{ maxWidth: 1180, mx: "auto", p: { xs: 2, md: 3 } }}>
        {children}
      </Box>
    </>
  );
}
