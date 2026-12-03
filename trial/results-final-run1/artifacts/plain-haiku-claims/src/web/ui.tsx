import type { ReactNode } from "react";
import { AppBar, Box, Button, Stack, Toolbar, Typography } from "@mui/material";
import { styled, type Theme } from "@mui/material/styles";
import { navigate } from "./router.ts";
import { resources } from "./resources.ts";
import { useSession, useTheme } from "./state.ts";

function controlBase(theme: Theme) {
  return {
    font: "inherit",
    fontSize: "0.95rem",
    width: "100%",
    boxSizing: "border-box" as const,
    padding: "9px 12px",
    borderRadius: 6,
    border: `1px solid ${theme.palette.divider}`,
    background: theme.palette.background.paper,
    color: theme.palette.text.primary,
    "&:focus": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 0 },
    "&[aria-invalid='true']": { borderColor: theme.palette.error.main },
  };
}

// Native controls, so that every test id, id and aria attribute lands on the element itself.
export const Input = styled("input")(({ theme }) => controlBase(theme));
export const Textarea = styled("textarea")(({ theme }) => ({
  ...controlBase(theme),
  minHeight: 88,
  resize: "vertical",
}));
export const Select = styled("select")(({ theme }) => controlBase(theme));

export const NativeDialog = styled("dialog")(({ theme }) => ({
  border: "none",
  borderRadius: 8,
  padding: 24,
  maxWidth: 420,
  width: "calc(100% - 48px)",
  background: theme.palette.background.paper,
  color: theme.palette.text.primary,
  boxShadow: theme.shadows[8],
  "&::backdrop": { background: "rgba(20, 18, 14, 0.45)" },
}));

/** A label above a control, with its error message under it. */
export function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <Box sx={{ display: "grid", gap: 0.5 }}>
      <Typography component="label" htmlFor={id} variant="body2" color="text.secondary">
        {label}
      </Typography>
      {children}
      {error && (
        <Typography id={`${id}-error`} variant="body2" color="error">
          {error}
        </Typography>
      )}
    </Box>
  );
}

type ClickLike = {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  preventDefault: () => void;
};

/** A plain link that moves within the page, unless the user asked for a new tab. */
export function linkTo(to: string) {
  return (e: ClickLike) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
}

export function Page({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Box>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ mb: 2, gap: 2, flexWrap: "wrap" }}
      >
        <Typography variant="h4" component="h1">
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Box>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const mode = useTheme((s) => s.mode);
  const toggle = useTheme((s) => s.toggle);
  const userId = useSession((s) => s.userId);
  const role = useSession((s) => s.role);
  const setUserId = useSession((s) => s.setUserId);
  const setRole = useSession((s) => s.setRole);
  return (
    <Box sx={{ minHeight: "100vh" }}>
      <AppBar position="static" color="transparent" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar sx={{ gap: 1.5, flexWrap: "wrap", py: 1 }}>
          <Typography
            variant="h6"
            component="a"
            href="/ui/"
            onClick={linkTo("/ui/")}
            sx={{ color: "text.primary", textDecoration: "none", mr: 1 }}
          >
            Claims office
          </Typography>
          {resources.map((r) => (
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
          <Box sx={{ width: 160 }}>
            <Input
              data-testid="session-user"
              aria-label="Signed in as"
              placeholder="User name"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
            />
          </Box>
          <Box sx={{ width: 130 }}>
            <Select
              data-testid="session-role"
              aria-label="Role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="">Customer</option>
              <option value="adjuster">Adjuster</option>
              <option value="finance">Finance</option>
              <option value="manager">Manager</option>
            </Select>
          </Box>
          <Button data-testid="theme-toggle" color="inherit" onClick={toggle}>
            {mode === "light" ? "Dark" : "Light"} theme
          </Button>
        </Toolbar>
      </AppBar>
      <Box component="main" sx={{ maxWidth: 1080, mx: "auto", p: 3 }}>
        {children}
      </Box>
    </Box>
  );
}
