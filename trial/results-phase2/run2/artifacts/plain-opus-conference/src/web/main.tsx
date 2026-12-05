import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { MotionConfig } from "motion/react";
import { queryClient } from "./api.ts";
import { App } from "./App.tsx";

type Mode = "light" | "dark";
const KEY = "panel-frame-theme";

function initialMode(): Mode {
  const set = document.documentElement.dataset.theme;
  return set === "dark" ? "dark" : "light";
}

function Root() {
  const [mode, setMode] = useState<Mode>(initialMode);
  const theme = useMemo(() => createTheme({ palette: { mode } }), [mode]);
  const toggle = () => {
    const next: Mode = mode === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage unavailable */
    }
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    document.documentElement.style.background = "";
    setMode(next);
  };
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <MotionConfig reducedMotion="never">
          <App mode={mode} onToggleMode={toggle} />
        </MotionConfig>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
