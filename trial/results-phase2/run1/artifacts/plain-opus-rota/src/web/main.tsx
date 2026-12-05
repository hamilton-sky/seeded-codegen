import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionProvider, ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { queryClient } from "./api.ts";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <MotionProvider level="subtle">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);
