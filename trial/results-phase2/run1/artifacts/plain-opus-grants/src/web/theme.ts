import { createTheme } from "@mui/material";
import { create } from "zustand";

export const THEME_KEY = "panel-frame-theme";
export type Mode = "light" | "dark";

function initialMode(): Mode {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function applyMode(mode: Mode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
}

export const useThemeMode = create<{ mode: Mode; setMode: (mode: Mode) => void }>()((set) => ({
  mode: initialMode(),
  setMode: (mode) => {
    try {
      window.localStorage.setItem(THEME_KEY, mode);
    } catch {
      // storage may be unavailable; the theme still changes for this page
    }
    applyMode(mode);
    set({ mode });
  },
}));

const serif = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';

export function makeTheme(mode: Mode) {
  const light = mode === "light";
  return createTheme({
    palette: {
      mode,
      primary: { main: light ? "#355c4b" : "#9cc9b2" },
      secondary: { main: light ? "#9a5b2e" : "#e2a878" },
      background: {
        default: light ? "#f5f0e6" : "#141917",
        paper: light ? "#fffcf6" : "#1d2421",
      },
      text: {
        primary: light ? "#2b2a26" : "#e6ece8",
        secondary: light ? "#6b665c" : "#a5b1ab",
      },
      divider: light ? "#e4dccb" : "#323d38",
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      h1: { fontFamily: serif, fontWeight: 600 },
      h2: { fontFamily: serif, fontWeight: 600 },
      h3: { fontFamily: serif, fontWeight: 600 },
      h4: { fontFamily: serif, fontWeight: 600 },
      h5: { fontFamily: serif, fontWeight: 600 },
      h6: { fontFamily: serif, fontWeight: 600 },
    },
    components: {
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { textTransform: "none", fontWeight: 600 } },
      },
      MuiTableCell: { styleOverrides: { head: { fontWeight: 700 } } },
    },
  });
}
