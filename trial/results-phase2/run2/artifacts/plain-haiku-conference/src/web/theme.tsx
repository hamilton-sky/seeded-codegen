import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";

const STORAGE_KEY = "panel-frame-theme";

export type ThemeMode = "light" | "dark";

function readMode(): ThemeMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

interface ThemeModeValue {
  mode: ThemeMode;
  toggle: () => void;
}

const ModeContext = createContext<ThemeModeValue>({ mode: "light", toggle: () => {} });

// The MUI default theme, in light or dark mode. The mode is kept in localStorage
// under "panel-frame-theme" and mirrored to data-theme on <html>.
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(readMode);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Storage may be unavailable; the theme still applies for this page.
    }
  }, [mode]);

  const theme = useMemo(() => createTheme({ palette: { mode } }), [mode]);
  const value = useMemo<ThemeModeValue>(
    () => ({
      mode,
      toggle: () => setMode((m) => (m === "light" ? "dark" : "light")),
    }),
    [mode],
  );

  return (
    <ModeContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </ModeContext.Provider>
  );
}

export function useThemeMode(): ThemeModeValue {
  return useContext(ModeContext);
}
