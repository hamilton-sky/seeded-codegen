import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";

const themeScript = getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" });

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [
    react(),
    {
      name: "theme-bootstrap",
      transformIndexHtml(html) {
        return html.replace("<!--theme-bootstrap-->", `<script>${themeScript}</script>`);
      },
    },
  ],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
  },
});
