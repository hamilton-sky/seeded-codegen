import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";

/** Inlines panel-frame-ui's theme bootstrap script in index.html's <head>, so the theme applies before first paint. */
function themeBootstrap(): Plugin {
  return {
    name: "theme-bootstrap",
    transformIndexHtml(html) {
      const script = getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" });
      return html.replace("<!--theme-bootstrap-->", `<script>${script}</script>`);
    },
  };
}

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [themeBootstrap(), react()],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
});
