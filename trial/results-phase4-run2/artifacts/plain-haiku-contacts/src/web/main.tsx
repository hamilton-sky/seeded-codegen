import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "panel-frame-ui/styles.css";
import "./app.css";
import "./dark.css";
import { App } from "./App.tsx";

const container = document.getElementById("root");
if (!container) throw new Error("missing #root element");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
