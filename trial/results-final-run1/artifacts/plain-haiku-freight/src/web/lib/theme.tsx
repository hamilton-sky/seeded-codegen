import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/** The theme is kept under this localStorage key; index.html applies it before the first paint. */
const STORAGE_KEY = "panel-frame-theme";

export type Theme = "light" | "dark";

interface ThemeValue {
  theme: Theme;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeValue>({ theme: "light", toggle: () => undefined });

function readTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // storage can be unavailable; the theme still applies for this page
    }
  }, [theme]);

  const value: ThemeValue = {
    theme,
    toggle: () => setTheme((current) => (current === "dark" ? "light" : "dark")),
  };
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}
