import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import "./styles.css";
import { App } from "./App";
import { queryClient } from "./lib/query";

// The index.html script has already set this before first paint; keep it in step with the stored choice.
document.documentElement.dataset.theme = localStorage.getItem("panel-frame-theme") === "dark" ? "dark" : "light";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("missing #root");
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename="/ui">
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
