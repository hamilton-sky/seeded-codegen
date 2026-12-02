import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "panel-frame-ui/styles.css";
import "./app.css";
import { App } from "./App.tsx";
import { RouterProvider } from "./router.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider>
      <App />
    </RouterProvider>
  </StrictMode>,
);
