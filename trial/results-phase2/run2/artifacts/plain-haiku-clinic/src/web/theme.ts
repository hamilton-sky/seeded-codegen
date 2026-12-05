import { createTheme } from "@mui/material/styles";

export type Mode = "light" | "dark";

// The calm blue "ocean" theme, light and dark.
export function oceanTheme(mode: Mode) {
  const light = mode === "light";
  return createTheme({
    palette: {
      mode,
      primary: { main: light ? "#1565c0" : "#7fb8ff" },
      secondary: { main: light ? "#00838f" : "#4dd0e1" },
      background: {
        default: light ? "#eef5fb" : "#0b1822",
        paper: light ? "#ffffff" : "#132636",
      },
    },
    shape: { borderRadius: 10 },
    typography: { h4: { fontWeight: 600 }, button: { textTransform: "none", fontWeight: 600 } },
  });
}
