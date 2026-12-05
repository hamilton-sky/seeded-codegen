import { createTheme } from "@mui/material/styles";
import { create } from "zustand";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "panel-frame-theme";

function storedMode(): ThemeMode {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    stored = null;
  }
  return stored === "light" ? "light" : "dark";
}

const startMode = storedMode();
document.documentElement.dataset.theme = startMode;

interface ThemeState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

export const useThemeStore = create<ThemeState>()((set) => ({
  mode: startMode,
  setMode: (mode) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Storage may be unavailable; the theme still applies for this page.
    }
    document.documentElement.dataset.theme = mode;
    set({ mode });
  },
}));

export function buildTheme(mode: ThemeMode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#f0b35a" : "#8a5a1c" },
      background: dark
        ? { default: "#15120e", paper: "#201b15" }
        : { default: "#f7f3ec", paper: "#ffffff" },
    },
    shape: { borderRadius: 8 },
    typography: {
      fontSize: 13,
      button: { textTransform: "none" },
    },
    components: {
      MuiButton: { defaultProps: { size: "small" } },
      MuiTableCell: { styleOverrides: { root: { padding: "6px 10px" } } },
    },
  });
}
