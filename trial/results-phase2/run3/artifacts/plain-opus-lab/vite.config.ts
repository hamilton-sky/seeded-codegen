import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "./node_modules/panel-frame-ui/dist/theme-bootstrap.js";

const themeScript = getThemeBootstrapScript(
  { type: "localStorage", key: "panel-frame-theme" },
  { initialTheme: "dark" },
);

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [
    react(),
    {
      name: "theme-bootstrap",
      transformIndexHtml(html: string) {
        return html.replace("<!--theme-bootstrap-->", `<script>${themeScript}</script>`);
      },
    },
  ],
  build: { outDir: "../../dist/web", emptyOutDir: true },
});
