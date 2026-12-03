import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import { createTheme, ThemeProvider } from '@mui/material/styles';

export type Mode = 'light' | 'dark';

const STORAGE_KEY = 'panel-frame-theme';

type ThemeModeValue = { mode: Mode; toggle: () => void };

const ThemeModeContext = createContext<ThemeModeValue>({ mode: 'light', toggle: () => {} });

function readMode(): Mode {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function buildTheme(mode: Mode) {
  const light = mode === 'light';
  return createTheme({
    palette: {
      mode,
      primary: { main: light ? '#2f5d50' : '#8fc3b1' },
      secondary: { main: light ? '#8a5a2b' : '#d9b48a' },
      background: light
        ? { default: '#f6f2e9', paper: '#fffdf7' }
        : { default: '#101614', paper: '#18211e' },
      divider: light ? '#e2dacb' : '#2e3b36',
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      h4: { fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 600 },
      h5: { fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 600 },
      h6: { fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 600 },
    },
  });
}

export function ThemeRoot({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(readMode);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
  }, [mode]);

  const value = useMemo<ThemeModeValue>(
    () => ({
      mode,
      toggle: () => {
        const next: Mode = mode === 'light' ? 'dark' : 'light';
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Storage can be unavailable; the theme still changes for this page.
        }
        setMode(next);
      },
    }),
    [mode],
  );
  const theme = useMemo(() => buildTheme(mode), [mode]);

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
