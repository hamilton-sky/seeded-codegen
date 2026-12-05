import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CssBaseline, ThemeProvider as MuiThemeProvider, createTheme } from "@mui/material";

export const THEME_KEY = "panel-frame-theme";
export type Mode = "light" | "dark";

function initialMode(): Mode {
  const attr = document.documentElement.dataset.theme;
  if (attr === "light" || attr === "dark") return attr;
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "light" || v === "dark") return v;
  } catch {
    /* ignore */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** The calm blue "ocean" palette. */
function oceanTheme(mode: Mode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#5ab4e5" : "#1769aa", contrastText: dark ? "#06121c" : "#ffffff" },
      secondary: { main: dark ? "#4dd0c8" : "#00897b" },
      error: { main: dark ? "#f28b82" : "#c62828" },
      success: { main: dark ? "#81c995" : "#2e7d32" },
      warning: { main: dark ? "#fdd663" : "#ed6c02" },
      background: {
        default: dark ? "#0b1622" : "#f3f8fc",
        paper: dark ? "#122333" : "#ffffff",
      },
      text: {
        primary: dark ? "#e3eef7" : "#0d2a3f",
        secondary: dark ? "#9fb7c9" : "#4b6478",
      },
      divider: dark ? "#23384b" : "#d6e4ef",
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: '"Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      h1: { fontSize: "1.6rem", fontWeight: 600 },
      h2: { fontSize: "1.25rem", fontWeight: 600 },
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiTableCell: { styleOverrides: { head: { fontWeight: 600 } } },
    },
  });
}

interface ThemeCtx {
  mode: Mode;
  toggle: () => void;
}
const Ctx = createContext<ThemeCtx>({ mode: "light", toggle: () => {} });
export const useThemeMode = () => useContext(Ctx);

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    document.documentElement.style.background = "";
  }, [mode]);
  const theme = useMemo(() => oceanTheme(mode), [mode]);
  const value = useMemo(
    () => ({
      mode,
      toggle: () =>
        setMode((m) => {
          const next = m === "dark" ? "light" : "dark";
          try {
            localStorage.setItem(THEME_KEY, next);
          } catch {
            /* ignore */
          }
          return next;
        }),
    }),
    [mode],
  );
  return (
    <Ctx.Provider value={value}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </Ctx.Provider>
  );
}
