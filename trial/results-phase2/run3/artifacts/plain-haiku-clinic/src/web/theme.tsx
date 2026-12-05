import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material';

export type Mode = 'light' | 'dark';
export const THEME_KEY = 'panel-frame-theme';

interface ThemeModeValue {
  mode: Mode;
  toggle: () => void;
}

const ThemeModeContext = createContext<ThemeModeValue>({ mode: 'light', toggle: () => undefined });

export function useThemeMode(): ThemeModeValue {
  return useContext(ThemeModeContext);
}

function readMode(): Mode {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

// The calm blue "ocean" palette, in light and dark.
function oceanTheme(mode: Mode) {
  const light = mode === 'light';
  return createTheme({
    palette: {
      mode,
      primary: { main: light ? '#0a6ebd' : '#7ec3f5', dark: light ? '#064d85' : '#4aa3e8' },
      secondary: { main: light ? '#2a9d8f' : '#5fd3c4' },
      background: {
        default: light ? '#eef6fb' : '#0c1b26',
        paper: light ? '#ffffff' : '#132836',
      },
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    },
  });
}

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(readMode);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    try {
      window.localStorage.setItem(THEME_KEY, mode);
    } catch {
      // storage may be unavailable; the theme still applies for this page
    }
  }, [mode]);

  const theme = useMemo(() => oceanTheme(mode), [mode]);
  const value = useMemo<ThemeModeValue>(
    () => ({ mode, toggle: () => setMode((m) => (m === 'light' ? 'dark' : 'light')) }),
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

// Shared look for the plain native inputs on the pages.
export const fieldSx = {
  width: '100%',
  font: 'inherit',
  p: 1.2,
  borderRadius: 2,
  border: '1px solid',
  borderColor: 'divider',
  bgcolor: 'background.paper',
  color: 'text.primary',
  '&:focus': { outline: '2px solid', outlineColor: 'primary.main' },
  '&[aria-invalid="true"]': { borderColor: 'error.main' },
} as const;
