import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";

/** Puts panel-frame-ui's theme bootstrap script inline in index.html's <head>, so the theme applies before first paint. */
function themeBootstrap(): Plugin {
  const script = getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" });
  return {
    name: "theme-bootstrap",
    transformIndexHtml(html) {
      return html.replace("<!-- theme-bootstrap -->", `<script>${script}</script>`);
    },
  };
}

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [react(), themeBootstrap()],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
});
