import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createTheme, CssBaseline, ThemeProvider } from "@mui/material";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "panel-frame-theme";

interface ThemeModeValue {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

const ThemeModeContext = createContext<ThemeModeValue>({ mode: "light", setMode: () => undefined });

function readMode(): ThemeMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

// A light, paper-like theme, and a dark one for the same pages.
function buildTheme(mode: ThemeMode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      background: { default: dark ? "#111715" : "#f7f2e8", paper: dark ? "#1a2421" : "#fffdf7" },
      text: { primary: dark ? "#e4ebe8" : "#2b2a26", secondary: dark ? "#a7b5af" : "#6b665c" },
      primary: { main: dark ? "#9cc3ae" : "#4d6b5b" },
      secondary: { main: dark ? "#d0b07a" : "#8a6a3d" },
      divider: dark ? "#2e3a35" : "#e2d9c8",
    },
    shape: { borderRadius: 6 },
    components: {
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    },
  });
}

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const theme = useMemo(() => buildTheme(mode), [mode]);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
  }, [mode]);

  const setMode = (next: ThemeMode) => {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage unavailable: the choice lasts for this page only
    }
    setModeState(next);
  };

  return (
    <ThemeModeContext.Provider value={{ mode, setMode }}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </ThemeModeContext.Provider>
  );
}

export function useThemeMode(): ThemeModeValue {
  return useContext(ThemeModeContext);
}
