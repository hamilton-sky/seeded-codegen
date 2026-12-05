import { useEffect, useMemo, type ReactNode } from "react";
import { create } from "zustand";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";

export type Mode = "light" | "dark";
const KEY = "panel-frame-theme";

function initial(): Mode {
  const d = document.documentElement.dataset.theme;
  return d === "dark" ? "dark" : "light";
}

export const useThemeStore = create<{ mode: Mode; toggle: () => void }>((set, get) => ({
  mode: initial(),
  toggle: () => {
    const mode: Mode = get().mode === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* storage may be unavailable */
    }
    set({ mode });
  },
}));

export function AppTheme({ children }: { children: ReactNode }) {
  const mode = useThemeStore((s) => s.mode);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    root.style.background = "";
  }, [mode]);
  // Follow a change made in another tab.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY && (e.newValue === "light" || e.newValue === "dark")) useThemeStore.setState({ mode: e.newValue });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const theme = useMemo(() => createTheme({ palette: { mode } }), [mode]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline enableColorScheme />
      {children}
    </ThemeProvider>
  );
}
