import { createTheme } from "@mui/material/styles";
import { create } from "zustand";

export type Mode = "light" | "dark";
const KEY = "panel-frame-theme";

function initial(): Mode {
  const d = document.documentElement.dataset.theme;
  return d === "dark" ? "dark" : "light";
}

function apply(mode: Mode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
}

export const useThemeMode = create<{ mode: Mode; toggle: () => void }>((set, get) => ({
  mode: initial(),
  toggle: () => {
    const mode: Mode = get().mode === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* storage unavailable */
    }
    apply(mode);
    set({ mode });
  },
}));

apply(useThemeMode.getState().mode);

export function makeTheme(mode: Mode) {
  const light = mode === "light";
  return createTheme({
    palette: {
      mode,
      primary: { main: light ? "#3d5a57" : "#9cc9c1" },
      secondary: { main: light ? "#8a5a3b" : "#d9a88a" },
      background: light ? { default: "#f5f0e6", paper: "#fffcf6" } : { default: "#161412", paper: "#1f1c19" },
      text: light ? { primary: "#2b2620", secondary: "#6b6258" } : { primary: "#ece6dc", secondary: "#b3a99c" },
      divider: light ? "#e3dacb" : "#3a342d",
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      h4: { fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 600 },
      h5: { fontFamily: 'Georgia, "Times New Roman", serif' },
      h6: { fontFamily: 'Georgia, "Times New Roman", serif' },
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiTableCell: { styleOverrides: { head: { whiteSpace: "nowrap" } } },
    },
  });
}
