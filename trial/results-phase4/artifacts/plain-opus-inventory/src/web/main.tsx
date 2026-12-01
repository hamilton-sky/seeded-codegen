import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./app.css";
import { App } from "./App.tsx";
import { themePersistence } from "./theme.ts";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={themePersistence}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
