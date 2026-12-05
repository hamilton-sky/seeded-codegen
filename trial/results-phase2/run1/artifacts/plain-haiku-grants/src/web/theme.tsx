import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";

export const THEME_KEY = "panel-frame-theme";

export type ThemeMode = "light" | "dark";

interface ThemeModeValue {
  mode: ThemeMode;
  toggle: () => void;
}

const ThemeModeContext = createContext<ThemeModeValue>({ mode: "light", toggle: () => {} });

function readMode(): ThemeMode {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

const LIGHT = { default: "#f6f2e9", paper: "#fffdf8" };
const DARK = { default: "#141816", paper: "#1d2420" };

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(readMode);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
  }, [mode]);

  const value = useMemo<ThemeModeValue>(
    () => ({
      mode,
      toggle: () => {
        const next: ThemeMode = mode === "light" ? "dark" : "light";
        try {
          localStorage.setItem(THEME_KEY, next);
        } catch {
          // storage is unavailable; the theme still changes for this page
        }
        setMode(next);
      },
    }),
    [mode],
  );

  const theme = useMemo(
    () =>
      createTheme({
        palette: {
          mode,
          background: mode === "light" ? LIGHT : DARK,
          primary: { main: mode === "light" ? "#2f5d50" : "#8fc7b3" },
          secondary: { main: mode === "light" ? "#8a5a2b" : "#e0b98a" },
        },
        shape: { borderRadius: 8 },
        typography: {
          fontFamily: '"Iowan Old Style", Georgia, "Times New Roman", serif',
        },
      }),
    [mode],
  );

  return (
    <ThemeModeContext.Provider value={value}>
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
