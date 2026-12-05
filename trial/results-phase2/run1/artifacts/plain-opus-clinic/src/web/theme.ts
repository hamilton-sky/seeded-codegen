import { createTheme } from "@mui/material/styles";
import type { Mode } from "./stores.ts";

/** The calm blue "ocean" theme. */
export function oceanTheme(mode: Mode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#5cb8e6" : "#0b6fa4" },
      secondary: { main: dark ? "#4fd1c5" : "#13878f" },
      background: {
        default: dark ? "#0a1824" : "#f2f7fb",
        paper: dark ? "#10263a" : "#ffffff",
      },
      text: {
        primary: dark ? "#e3eef5" : "#0d2a3a",
        secondary: dark ? "#94b3c7" : "#557185",
      },
      divider: dark ? "#22405a" : "#d4e3ee",
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif',
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { transition: "background-color .2s ease, transform .15s ease", "&:active": { transform: "scale(0.98)" } } },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    },
  });
}
