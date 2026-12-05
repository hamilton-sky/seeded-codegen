import { createTheme } from "@mui/material";
import { create } from "zustand";

export type Mode = "light" | "dark";
const KEY = "panel-frame-theme";

function initialMode(): Mode {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export const useThemeStore = create<{ mode: Mode; toggle: () => void }>()((set) => ({
  mode: initialMode(),
  toggle: () =>
    set((state) => {
      const mode: Mode = state.mode === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, mode);
      } catch {
        // Storage can be unavailable; the theme still changes for this page.
      }
      return { mode };
    }),
}));

export function createAppTheme(mode: Mode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#6fd0b0" : "#1d6b57" },
      background: {
        default: dark ? "#111715" : "#f4f7f6",
        paper: dark ? "#18211e" : "#ffffff",
      },
      divider: dark ? "#2c3a35" : "#d7e0dc",
    },
    shape: { borderRadius: 6 },
    typography: { fontSize: 13, button: { textTransform: "none" } },
    components: {
      MuiButton: { defaultProps: { size: "small" } },
      MuiTableCell: { styleOverrides: { root: { padding: "6px 10px" } } },
    },
  });
}
