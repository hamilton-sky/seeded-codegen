import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Mode = "light" | "dark";

const STORAGE_KEY = "panel-frame-theme";

interface ModeState {
  mode: Mode;
  setMode: (mode: Mode) => void;
}

const ModeContext = createContext<ModeState>({ mode: "dark", setMode: () => undefined });

function storedMode(): Mode {
  try {
    return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function buildTheme(mode: Mode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#7fb89a" : "#2e6b4f" },
      background: dark
        ? { default: "#101412", paper: "#171d1a" }
        : { default: "#f4f6f5", paper: "#ffffff" },
      divider: dark ? "#2a332f" : "#d9dfdc",
    },
    shape: { borderRadius: 6 },
    typography: { fontSize: 13, button: { textTransform: "none" } },
    components: {
      MuiTableCell: { styleOverrides: { root: { padding: "6px 10px" } } },
    },
  });
}

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(storedMode);
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Storage can be unavailable; the theme still applies for this page.
    }
  }, [mode]);
  const theme = useMemo(() => buildTheme(mode), [mode]);
  const value = useMemo(() => ({ mode, setMode }), [mode]);
  return (
    <ModeContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </ModeContext.Provider>
  );
}

export function useThemeMode(): ModeState {
  return useContext(ModeContext);
}
