import { createTheme, type Theme } from "@mui/material";
import type { ThemeMode } from "./stores.ts";

const serif = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';
const sans = '"Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';

export function makeTheme(mode: ThemeMode): Theme {
  const light = mode === "light";
  return createTheme({
    palette: {
      mode,
      primary: { main: light ? "#2f5d50" : "#8cc7b4" },
      secondary: { main: light ? "#7a5c2e" : "#d9b77e" },
      error: { main: light ? "#a23b2c" : "#f08b7a" },
      warning: { main: light ? "#a0651a" : "#e9b264" },
      success: { main: light ? "#3c7a3f" : "#8fd19a" },
      info: { main: light ? "#3b6a8f" : "#8fbde0" },
      background: light ? { default: "#f5f0e6", paper: "#fffdf7" } : { default: "#161513", paper: "#201e1b" },
      text: light
        ? { primary: "#2b2620", secondary: "#6b6255" }
        : { primary: "#ece6da", secondary: "#aaa194" },
      divider: light ? "#e3dac9" : "#3a3631",
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: sans,
      h4: { fontFamily: serif, fontWeight: 600, letterSpacing: "-0.01em" },
      h5: { fontFamily: serif, fontWeight: 600 },
      h6: { fontFamily: serif, fontWeight: 600 },
      button: { textTransform: "none", fontWeight: 600 },
    },
    transitions: { duration: { shortest: 120, shorter: 160, short: 200 } },
    components: {
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: "none",
            boxShadow: light ? "0 1px 2px rgba(60, 45, 20, 0.06)" : "none",
          },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { transition: "background-color 160ms ease, transform 120ms ease", "&:active": { transform: "translateY(1px)" } } },
      },
      MuiTableCell: {
        styleOverrides: {
          head: { fontWeight: 700, fontSize: "0.78rem", letterSpacing: "0.03em", textTransform: "uppercase", color: light ? "#6b6255" : "#aaa194" },
        },
      },
      MuiTableRow: { styleOverrides: { root: { transition: "background-color 140ms ease" } } },
    },
  });
}
