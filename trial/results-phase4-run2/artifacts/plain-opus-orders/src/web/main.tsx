import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { App } from "./App.tsx";
import { RouterProvider } from "./router.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

createRoot(root).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <RouterProvider>
        <App />
      </RouterProvider>
    </ThemeProvider>
  </StrictMode>,
);
