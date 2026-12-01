import "panel-frame-ui/styles.css";
import "./app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "panel-frame-ui";
import { App } from "./App.tsx";

const themePersistence = { type: "localStorage", key: "panel-frame-theme" } as const;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={themePersistence}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
