import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { App } from "./App.tsx";

const persistence = { type: "localStorage", key: "panel-frame-theme" } as const;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={persistence}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
