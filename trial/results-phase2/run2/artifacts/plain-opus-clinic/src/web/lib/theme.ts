import { createTheme, type Theme } from "@mui/material/styles";
import { create } from "zustand";

export const THEME_KEY = "panel-frame-theme";
export type Mode = "light" | "dark";

function initialMode(): Mode {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyMode(mode: Mode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  document.documentElement.style.background = mode === "dark" ? "#0a1621" : "#f2f7fa";
}

export const useThemeMode = create<{ mode: Mode; toggle: () => void }>((set, get) => {
  const mode = initialMode();
  applyMode(mode);
  return {
    mode,
    toggle: () => {
      const next: Mode = get().mode === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* storage unavailable */
      }
      applyMode(next);
      set({ mode: next });
    },
  };
});

/** The calm blue "ocean" theme. */
function ocean(mode: Mode): Theme {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#62b6e3" : "#0b6e99", contrastText: dark ? "#06202e" : "#ffffff" },
      secondary: { main: dark ? "#4fd1c5" : "#1f8a80" },
      error: { main: dark ? "#f28b82" : "#c62828" },
      success: { main: dark ? "#7fd8a6" : "#2e7d4f" },
      warning: { main: dark ? "#f6c177" : "#b26a00" },
      background: dark ? { default: "#0a1621", paper: "#102231" } : { default: "#f2f7fa", paper: "#ffffff" },
      text: dark ? { primary: "#e3eef5", secondary: "#9db4c4" } : { primary: "#12303f", secondary: "#4d6878" },
      divider: dark ? "rgba(148, 190, 214, 0.16)" : "rgba(11, 110, 153, 0.12)",
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif',
      h1: { fontSize: "1.6rem", fontWeight: 650 },
      h2: { fontSize: "1.2rem", fontWeight: 600 },
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { transition: "background-color 160ms ease, transform 120ms ease" } },
      },
      MuiTableRow: {
        styleOverrides: { root: { transition: "background-color 160ms ease" } },
      },
    },
  });
}

export const themes: Record<Mode, Theme> = { light: ocean("light"), dark: ocean("dark") };
