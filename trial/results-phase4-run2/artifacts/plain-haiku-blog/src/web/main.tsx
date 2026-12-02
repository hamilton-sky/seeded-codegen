import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./styles.css";
import "./dark.css";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
