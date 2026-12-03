import { createTheme } from "@mui/material/styles";
import type { Mode } from "./state.ts";

/** A light, paper-like theme, and its dark counterpart. */
export function makeTheme(mode: Mode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#c2a878" : "#6b4f2a" },
      secondary: { main: dark ? "#8fb3a4" : "#3f6b5c" },
      error: { main: dark ? "#ef8f84" : "#b3261e" },
      background: {
        default: dark ? "#1c1b19" : "#f5f1e8",
        paper: dark ? "#262420" : "#fffdf8",
      },
      text: {
        primary: dark ? "#ece7dc" : "#2b2823",
        secondary: dark ? "#b7afa0" : "#6d665a",
      },
      divider: dark ? "#48443c" : "#d9d1c0",
    },
    shape: { borderRadius: 8 },
    typography: {
      fontFamily: '"Georgia", "Times New Roman", serif',
    },
    components: {
      MuiButton: {
        styleOverrides: { root: { textTransform: "none" } },
      },
    },
  });
}
