import { createTheme } from "@mui/material/styles";
import { create } from "zustand";

export type Mode = "light" | "dark";

const KEY = "panel-frame-theme";

function readMode(): Mode {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export const useThemeMode = create<{ mode: Mode; toggle: () => void }>()((set, get) => ({
  mode: readMode(),
  toggle: () => {
    const next: Mode = get().mode === "dark" ? "light" : "dark";
    localStorage.setItem(KEY, next);
    set({ mode: next });
  },
}));

/** The calm blue "ocean" theme, in light and dark. */
export function oceanTheme(mode: Mode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#7DB8E0" : "#1E6A96", dark: dark ? "#16324A" : "#15506F" },
      secondary: { main: dark ? "#6CC4B5" : "#2A8C82" },
      background: {
        default: dark ? "#0C1A25" : "#EEF5F9",
        paper: dark ? "#132636" : "#FFFFFF",
      },
    },
    shape: { borderRadius: 10 },
  });
}
