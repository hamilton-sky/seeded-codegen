import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";
import { defineConfig, type Plugin } from "vite";

// Puts the theme bootstrap script inline in <head>, so the stored theme applies before first paint.
function themeBootstrap(): Plugin {
  return {
    name: "theme-bootstrap",
    transformIndexHtml(html) {
      const script = getThemeBootstrapScript(
        { type: "localStorage", key: "panel-frame-theme" },
        { initialTheme: "dark" },
      );
      return html.replace("<!--theme-bootstrap-->", `<script>${script}</script>`);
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
